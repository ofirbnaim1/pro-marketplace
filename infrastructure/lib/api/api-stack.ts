import { CfnOutput, Duration, Fn, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import { AccessLogFormat } from "aws-cdk-lib/aws-apigateway";
import {
  CfnStage,
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
  HttpStage,
  LogGroupLogDestination,
} from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { IUserPool, IUserPoolClient } from "aws-cdk-lib/aws-cognito";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { CfnPermission, FunctionUrlAuthType } from "aws-cdk-lib/aws-lambda";
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { IStringParameter, StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import { ProMarketEnvironmentConfig, resourceName } from "../../config/environment-config";
import { resolveDotNetLambdaCode } from "../constructs/dotnet-lambda-code";
import { createLogGroup } from "../constructs/log-group-defaults";
import { ProMarketFunction } from "../constructs/lambda-defaults";
import { applyStandardTags } from "../constructs/tagging";
import { pushParameterName } from "../async/push-parameters";
import {
  phoneSignInKeyParameterName,
  VERIFICATION_DATA_KEY_CURRENT_VERSION,
  VERIFICATION_DATA_KEY_READABLE_VERSIONS,
  verificationDataKeyPrefix,
} from "./marketplace-parameters";
import { databaseParameterName } from "../data/database-stack";
import { reviewPhonePepperParameterName, supportContactParameterName } from "./support-parameters";
import { turnstileSecretParameterName } from "./turnstile-parameters";

export interface ApiStackProps extends StackProps {
  readonly config: ProMarketEnvironmentConfig;
  readonly userPool: IUserPool;
  readonly userPoolClients: IUserPoolClient[];
  /** The ProMarket team's pool (ADR-0023); its tokens are accepted only on /api/v1/platform/*. */
  readonly operatorPool: IUserPool;
  readonly operatorPoolClients: IUserPoolClient[];
  /** Git commit SHA (or "local"), surfaced by the health endpoint's `version` field. */
  readonly buildVersion: string;
}

const ACCESS_LOG_FORMAT = AccessLogFormat.custom(
  JSON.stringify({
    requestId: "$context.requestId",
    routeKey: "$context.routeKey",
    status: "$context.status",
    responseLatency: "$context.responseLatency",
    integrationLatency: "$context.integrationLatency",
    sourceIp: "$context.identity.sourceIp",
    userAgent: "$context.identity.userAgent",
    authorizerPrincipal: "$context.authorizer.principalId",
    errorMessage: "$context.error.message",
  }),
);

/**
 * API Gateway HTTP API + the ProMarket.Api Lambda (ADR-0004, ADR-0002). This
 * phase only requires GET /api/v1/health (public) plus the minimum
 * technical plumbing to prove Cognito JWT authentication end to end
 * (GET /api/v1/me, protected) - both are needed to satisfy the required
 * smoke tests in LLD section 38 ("Cognito token can call an authenticated
 * test endpoint", "Unauthenticated request receives 401").
 *
 * No ProMarket function runs in a VPC (ADR-0022: the database is Neon over a
 * public TLS endpoint). The API connects as `promarket_app` and `promarket_platform`
 * (docs/26 section 7.2) through Neon's pooled endpoint, and may read exactly
 * those two passwords from SSM, never the owner URL or the migrator's.
 *
 * Route authorization (docs/56 section 3.7, docs/security/dast-2026-12.md F-9):
 * - Account and tenant routes: one `/api/v1/{proxy+}` route (GET, POST, PUT,
 *   PATCH, DELETE) and `GET /api/v1/me`, behind the customer pool's JWT
 *   authorizer (#560, SR-8: an anonymous request stops at the gateway and never
 *   takes the function's concurrency). Where phone sign-in is on
 *   (`featureFlags.enablePhoneSignIn`) its tokens come from a second issuer, which
 *   no single JWT authorizer trusts, so these routes have no gateway authorizer
 *   and the API's `account` scheme is the check.
 * - Operator routes: `/api/v1/platform/{proxy+}` behind the operator pool's own
 *   authorizer, always (ADR-0023).
 * - Anonymous routes, each its own route key without an authorizer: the health
 *   check, public reads, public POSTs (review-link preview, the fake payment
 *   page, the public join), phone sign-in's start, verify and refresh, and the
 *   payment providers' signed webhooks.
 * The API validates every token itself either way (ADR-0004 amendment): its
 * fallback policy requires an authenticated caller on every endpoint that is not
 * marked anonymous, so the gateway only ever refuses earlier, never allows more.
 */
export class ApiStack extends Stack {
  public readonly httpApi: HttpApi;
  public readonly apiFunction: ProMarketFunction;
  /** The private bucket for pictures (docs/33 section 6). */
  public readonly mediaBucket: Bucket;
  /** Domain of the API function's Function URL, the edge distribution's /api/* origin. */
  public readonly functionUrlDomain: string;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { config } = props;
    const database = this.databaseConnection(config);

    // Pictures (docs/33 section 6, D17): one private bucket. The apps POST uploads to presigned forms under
    // incoming/ (CORS for the apps' origins); the API re-encodes them into media/ and links them with presigned
    // GETs. Nothing is public. About US$0.10 a month at pilot size (owner approved S3 on 2026-10-17).
    this.mediaBucket = new Bucket(this, "MediaBucket", {
      bucketName: resourceName(config, `media-${config.accountId}`),
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      versioned: false,
      removalPolicy: config.environmentName === "prod" ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: false,
      lifecycleRules: [
        { id: "abort-incomplete-uploads", abortIncompleteMultipartUploadAfter: Duration.days(1) },
        { id: "expire-unfinished-uploads", prefix: "incoming/", expiration: Duration.days(1) },
      ],
      cors: [
        {
          allowedMethods: [HttpMethods.POST],
          allowedOrigins: [...config.corsAllowedOrigins],
          allowedHeaders: ["content-type"],
          maxAge: 3600,
        },
        // The console draws stories on a canvas from the presigned GETs (docs/37 section 7.3): without CORS the canvas
        // is tainted and can't be exported. An <img> needs none, so nothing else changes. Same origins, no headers.
        {
          allowedMethods: [HttpMethods.GET],
          allowedOrigins: [...config.corsAllowedOrigins],
          maxAge: 3600,
        },
      ],
    });

    this.apiFunction = new ProMarketFunction(this, "ApiFunction", config, {
      functionName: resourceName(config, "api"),
      component: "api",
      description: "ProMarket.Api - thin HTTP entry point behind API Gateway HTTP API",
      code: resolveDotNetLambdaCode("ProMarket.Api"),
      handler: "ProMarket.Api",
      memoryMb: config.lambda.apiMemoryMb,
      timeoutSeconds: config.lambda.apiTimeoutSeconds,
      reservedConcurrentExecutions: config.lambda.apiReservedConcurrency,
      environment: {
        BUILD_VERSION: props.buildVersion,
        // The API validates Cognito access tokens itself (ADR-0004
        // amendment), so it needs the issuer and the accepted app clients.
        COGNITO_ISSUER: `https://${props.userPool.userPoolProviderName}`,
        COGNITO_CLIENT_IDS: props.userPoolClients.map((client) => client.userPoolClientId).join(","),
        COGNITO_OPERATOR_ISSUER: `https://${props.operatorPool.userPoolProviderName}`,
        COGNITO_OPERATOR_CLIENT_IDS: props.operatorPoolClients.map((client) => client.userPoolClientId).join(","),
        // Origins of the apps, for the invitation and join links the API
        // returns (docs/26 section 5). Taken from the Cognito callback URLs,
        // so each app's origin is configured once.
        ADMIN_APP_URL: new URL(config.cognitoCallbackUrls.adminWeb[0]).origin,
        CLIENT_APP_URL: new URL(config.cognitoCallbackUrls.clientWeb[0]).origin,
        // Web push (docs/30 section 8): after a notification commits, the API
        // puts `notifications.deliver` on the work queue. The queue's address
        // comes from its fixed name, so this stack imports nothing from
        // Messaging. The API reads only the public VAPID key.
        WORK_QUEUE_URL: `https://sqs.${config.region}.amazonaws.com/${config.accountId}/${resourceName(config, "work")}`,
        VAPID_PUBLIC_KEY_PARAMETER: pushParameterName(config, "publicKey"),
        // Review verification numbers (docs/55): the API alone reads the data key, by name; the value never
        // passes through a template.
        VERIFICATION_DATA_KEY_PARAMETER_PREFIX: verificationDataKeyPrefix(config),
        VERIFICATION_DATA_KEY_CURRENT_VERSION: VERIFICATION_DATA_KEY_CURRENT_VERSION,
        // Phone sign-in (docs/56 section 3): the code-binding key's name. No PHONE_CODE_SENDER is set, so phone
        // sign-in stays off (503) until the owner approves the WhatsApp cost (D-5) and the phone pool.
        PHONE_SIGN_IN_KEY_PARAMETER: phoneSignInKeyParameterName(config),
        MEDIA_BUCKET: this.mediaBucket.bucketName,
        // The console's help contact (board #584, PL-4): a person writes it with one
        // command (docs/59 section 4); missing means no contact shown.
        SUPPORT_CONTACT_PARAMETER: supportContactParameterName(config),
        // The review requests' phone-hash pepper (docs/55 section 8, SEC-1 F-7): a SecureString a person writes before
        // review links work (docs/58 E-1); missing means review links by phone answer 503.
        REVIEW_PHONE_PEPPER_PARAMETER: reviewPhonePepperParameterName(config),
        // Cloudflare Turnstile on the abuse-prone forms (OPS-1): the secret key's name; a person writes the value.
        TURNSTILE_SECRET_PARAMETER: turnstileSecretParameterName(config),
        ...database.environment,
      },
    });

    for (const parameter of database.passwords) {
      parameter.grantRead(this.apiFunction.function);
    }

    // Grant by name only: fromStringParameterName would add a deploy-time SSM parameter, and the deploy
    // would fail until someone had written the key (tools/scripts/vapid-keys.mjs).
    StringParameter.fromStringParameterAttributes(this, "VapidPublicKeyParameter", {
      parameterName: pushParameterName(config, "publicKey"),
      forceDynamicReference: true,
    }).grantRead(this.apiFunction.function);
    // The support contact: by name only, like the VAPID key, so the deploy never waits for it to be written.
    StringParameter.fromStringParameterAttributes(this, "SupportContactParameter", {
      parameterName: supportContactParameterName(config),
      forceDynamicReference: true,
    }).grantRead(this.apiFunction.function);
    // The review phone pepper: by name only, like the support contact, so the deploy never waits for it.
    StringParameter.fromStringParameterAttributes(this, "ReviewPhonePepperParameter", {
      parameterName: reviewPhonePepperParameterName(config),
      forceDynamicReference: true,
    }).grantRead(this.apiFunction.function);
    // The Turnstile secret key: by name only, like the support contact. It is a SecureString under the default aws/ssm
    // key, which the account's principals can decrypt through SSM, so no kms statement is added (ADR-0026).
    StringParameter.fromStringParameterAttributes(this, "TurnstileSecretParameter", {
      parameterName: turnstileSecretParameterName(config),
      forceDynamicReference: true,
    }).grantRead(this.apiFunction.function);
    // The verification data key and the phone sign-in key: GetParameter on exact parameters only. The aws/ssm
    // key policy lets the account's principals decrypt through SSM, so no kms:* statement is added (ADR-0026).
    this.apiFunction.function.addToRolePolicy(
      new PolicyStatement({
        actions: ["ssm:GetParameter"],
        resources: [
          ...VERIFICATION_DATA_KEY_READABLE_VERSIONS.map(
            (version) =>
              `arn:aws:ssm:${config.region}:${config.accountId}:parameter${verificationDataKeyPrefix(config)}${version}`,
          ),
          `arn:aws:ssm:${config.region}:${config.accountId}:parameter${phoneSignInKeyParameterName(config)}`,
        ],
      }),
    );
    // Presign uploads to incoming/, read them back, write and delete pictures under media/. No list, no ACLs.
    this.apiFunction.function.addToRolePolicy(
      new PolicyStatement({
        actions: ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
        resources: [this.mediaBucket.arnForObjects("incoming/*"), this.mediaBucket.arnForObjects("media/*")],
      }),
    );
    this.apiFunction.function.addToRolePolicy(
      new PolicyStatement({
        actions: ["sqs:SendMessage"],
        resources: [`arn:aws:sqs:${config.region}:${config.accountId}:${resourceName(config, "work")}`],
      }),
    );

    // Account provisioning reads the caller's email from Cognito, because
    // access tokens carry no email claim (Phase 1 LLD section 2.3), and
    // DELETE /me removes the caller's user (docs/32 section 9). Only the
    // customer pool, and only these two calls.
    this.apiFunction.function.addToRolePolicy(
      new PolicyStatement({
        actions: ["cognito-idp:AdminGetUser", "cognito-idp:AdminDeleteUser"],
        resources: [props.userPool.userPoolArn],
      }),
    );

    const authorizer = new HttpUserPoolAuthorizer("CognitoAuthorizer", props.userPool, {
      userPoolClients: props.userPoolClients,
      authorizerName: resourceName(config, "cognito-jwt-authorizer"),
    });

    // ADR-0023: operator tokens are accepted only on /api/v1/platform/*, so that route has its own authorizer.
    const operatorAuthorizer = new HttpUserPoolAuthorizer("OperatorJwtAuthorizer", props.operatorPool, {
      userPoolClients: props.operatorPoolClients,
      authorizerName: resourceName(config, "operator-jwt-authorizer"),
    });

    this.httpApi = new HttpApi(this, "HttpApi", {
      apiName: config.apiName,
      description: "ProMarket HTTP API (Amazon API Gateway HTTP API, per ADR-0004)",
      createDefaultStage: false,
      // With an edge in front, every call comes through the distribution's
      // /api/* origin (the Function URL) and its WAF, so the default
      // execute-api URL would only be a way around them (#122).
      disableExecuteApiEndpoint: config.featureFlags.enableFrontendHosting,
      corsPreflight: {
        allowOrigins: [...config.corsAllowedOrigins],
        allowMethods: [
          CorsHttpMethod.GET,
          CorsHttpMethod.POST,
          CorsHttpMethod.PUT,
          CorsHttpMethod.PATCH,
          CorsHttpMethod.DELETE,
          CorsHttpMethod.OPTIONS,
        ],
        // If-Match carries the version on PATCH (concurrency.conflict); the
        // apps read Location after a create and Retry-After after a 429.
        allowHeaders: ["Content-Type", "Authorization", "X-ProMarket-Authorization", "X-Correlation-Id", "If-Match"],
        exposeHeaders: ["Location", "Retry-After", "X-Correlation-Id"],
        allowCredentials: false,
        maxAge: Duration.hours(2),
      },
    });

    const integration = new HttpLambdaIntegration("ApiIntegration", this.apiFunction.function);

    this.httpApi.addRoutes({
      path: "/api/v1/health",
      methods: [HttpMethod.GET],
      integration,
    });

    // Account and tenant routes: the customer pool's authorizer, unless phone sign-in's second issuer must reach them
    // too (F-9); then the API's own validation is the check.
    const accountAuthorizer = config.featureFlags.enablePhoneSignIn ? undefined : authorizer;
    this.httpApi.addRoutes({
      path: "/api/v1/me",
      methods: [HttpMethod.GET],
      integration,
      authorizer: accountAuthorizer,
    });

    // Explicit methods, never ANY: ANY includes OPTIONS, which would send CORS
    // preflights to the function (405) instead of letting the gateway's CORS
    // configuration answer them. Browsers refuse a non-2xx preflight.
    this.httpApi.addRoutes({
      path: "/api/v1/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE],
      integration,
      authorizer: accountAuthorizer,
    });
    this.httpApi.addRoutes({
      path: "/api/v1/platform/{proxy+}",
      methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE],
      integration,
      authorizer: operatorAuthorizer,
    });

    // The anonymous routes get route keys of their own, without an authorizer (F-9), so the stage can throttle them
    // lower than the rest (board #404, S-A). API Gateway matches the most specific route, so the function sees the same
    // requests. Each is anonymous in the API too (`AllowAnonymous`); the API checks what it must itself: the link's
    // token, the code, the refresh token, the webhook's signature.
    const throttledRoutes = [
      // The directory, business pages, reviews and ratings.
      ...this.httpApi.addRoutes({ path: "/api/v1/public/{proxy+}", methods: [HttpMethod.GET], integration }),
      // Review-link preview, the fake payment page's completion (local and dev only) and the public join (checked by the API).
      ...this.httpApi.addRoutes({ path: "/api/v1/public/{proxy+}", methods: [HttpMethod.POST], integration }),
      // Phone sign-in's start, verify and refresh (docs/56 section 3); 503 where phone sign-in is not on.
      ...this.httpApi.addRoutes({ path: "/api/v1/auth/phone/{proxy+}", methods: [HttpMethod.POST], integration }),
      // OPS-1: the signed-in writes worth abusing; the catch-all route below keeps their authorizer.
      ...this.httpApi.addRoutes({ path: "/api/v1/me/inquiries", methods: [HttpMethod.POST], integration, authorizer }),
      ...this.httpApi.addRoutes({ path: "/api/v1/reviews", methods: [HttpMethod.POST], integration, authorizer }),
      ...this.httpApi.addRoutes({ path: "/api/v1/organizations", methods: [HttpMethod.POST], integration, authorizer }),
    ];
    // The payment providers' webhooks (docs/53 section 8): signed, checked by the API; the stage's default throttle,
    // so a provider's retries are never refused for a visitor's burst.
    this.httpApi.addRoutes({ path: "/api/v1/webhooks/billing/{provider}", methods: [HttpMethod.POST], integration });
    // Meta's WhatsApp webhook (docs/56 section 2.1, M-7): GET once to register (the verify token), POST for delivery
    // statuses (the app secret's X-Hub-Signature-256), both checked by the API; 404 until WhatsApp is connected.
    this.httpApi.addRoutes({
      path: "/api/v1/webhooks/whatsapp",
      methods: [HttpMethod.GET, HttpMethod.POST],
      integration,
    });

    const accessLogGroup = createLogGroup(this, "AccessLogGroup", config, {
      logGroupName: `/aws/apigateway/${config.apiName}`,
    });

    const stage = new HttpStage(this, "DefaultStage", {
      httpApi: this.httpApi,
      stageName: "$default",
      autoDeploy: true,
      throttle: { rateLimit: 50, burstLimit: 100 },
      // Per-route metrics bill as custom metrics ($0.30 each a month past the free 10): about $2.50 a
      // month here in Nov 2026. ADR-0021: off; the free per-API Count/4xx/5xx/Latency metrics stay.
      detailedMetricsEnabled: false,
      accessLogSettings: {
        destination: new LogGroupLogDestination(accessLogGroup),
        format: ACCESS_LOG_FORMAT,
      },
    });
    const { reads, join, signIn } = config.publicThrottle;
    const { writes } = config.abuseThrottle;
    const throttle = (limits: { rateLimit: number; burstLimit: number }) => ({
      ThrottlingRateLimit: limits.rateLimit,
      ThrottlingBurstLimit: limits.burstLimit,
    });
    (stage.node.defaultChild as CfnStage).routeSettings = {
      "GET /api/v1/public/{proxy+}": throttle(reads),
      "POST /api/v1/public/{proxy+}": throttle(join),
      "POST /api/v1/auth/phone/{proxy+}": throttle(signIn),
      "POST /api/v1/me/inquiries": throttle(writes),
      "POST /api/v1/reviews": throttle(writes),
      "POST /api/v1/organizations": throttle(writes),
    };
    // A stage's route settings must name routes that already exist.
    for (const route of throttledRoutes) stage.node.addDependency(route);

    // The edge distribution's /api/* origin (ADR-0009 amendment). AWS_IAM means
    // only signed requests get in: CloudFront signs every one with its origin
    // access control, so the URL cannot be called directly.
    const functionUrl = this.apiFunction.function.addFunctionUrl({ authType: FunctionUrlAuthType.AWS_IAM });
    this.functionUrlDomain = Fn.select(2, Fn.split("/", functionUrl.url));

    // The distribution lives in us-east-1 and reads this stack's URL, so it
    // cannot be referenced from here. Once its id is in the environment config
    // (after the edge's first deploy) only it may invoke; until then any
    // distribution of this account may, and the URL stays private to them (#124).
    const distributions = `arn:${this.partition}:cloudfront::${this.account}:distribution/${config.edgeDistributionId ?? "*"}`;
    new CfnPermission(this, "AllowCloudFrontInvokeFunctionUrl", {
      action: "lambda:InvokeFunctionUrl",
      functionName: this.apiFunction.function.functionName,
      principal: "cloudfront.amazonaws.com",
      sourceArn: distributions,
      functionUrlAuthType: "AWS_IAM",
    });
    // Lambda also checks lambda:InvokeFunction for requests signed by an OAC.
    new CfnPermission(this, "AllowCloudFrontInvokeFunction", {
      action: "lambda:InvokeFunction",
      functionName: this.apiFunction.function.functionName,
      principal: "cloudfront.amazonaws.com",
      sourceArn: distributions,
    });

    new CfnOutput(this, "FunctionUrlDomain", {
      description: "The API function's Function URL domain - the edge stack reads it across Regions",
      value: this.functionUrlDomain,
    });

    // Behind an edge the execute-api URL is off (#122) and the API's base URL
    // is the distribution's (the edge stack's DistributionDomainName output).
    if (!config.featureFlags.enableFrontendHosting) {
      new CfnOutput(this, "HttpApiUrl", {
        description: "Base URL for the ProMarket HTTP API - read by the deployment smoke test",
        value: this.httpApi.apiEndpoint,
      });
    }

    applyStandardTags(this, config, "api");
  }

  /**
   * Where the API's runtime roles connect, and the two password parameters
   * the function may read. Empty until the environment's Neon project exists.
   */
  private databaseConnection(config: ProMarketEnvironmentConfig): {
    environment: Record<string, string>;
    passwords: IStringParameter[];
  } {
    if (config.neon.pooledHost === undefined || config.neon.databaseName === undefined) {
      return { environment: {}, passwords: [] };
    }

    const [application, platform] = (["applicationPassword", "platformPassword"] as const).map((key) =>
      StringParameter.fromSecureStringParameterAttributes(this, `${key}Parameter`, {
        parameterName: databaseParameterName(config, key),
      }),
    );

    return {
      environment: {
        DATABASE_HOST: config.neon.pooledHost,
        DATABASE_NAME: config.neon.databaseName,
        DATABASE_APP_PASSWORD_PARAMETER: application.parameterName,
        DATABASE_PLATFORM_PASSWORD_PARAMETER: platform.parameterName,
      },
      passwords: [application, platform],
    };
  }
}
