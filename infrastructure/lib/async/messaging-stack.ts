import { Stack, StackProps } from "aws-cdk-lib";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { CfnSchedule } from "aws-cdk-lib/aws-scheduler";
import { StringParameter } from "aws-cdk-lib/aws-ssm";
import { Construct } from "constructs";
import { ProMarketEnvironmentConfig, resourceName } from "../../config/environment-config";
import { resolveDotNetLambdaCode } from "../constructs/dotnet-lambda-code";
import { ProMarketFunction } from "../constructs/lambda-defaults";
import { SecureQueue } from "../constructs/secure-queue";
import { applyStandardTags } from "../constructs/tagging";
import { databaseParameterName } from "../data/database-stack";
import { pushParameterName, vapidSubject } from "./push-parameters";

export interface MessagingStackProps extends StackProps {
  readonly config: ProMarketEnvironmentConfig;
}

/**
 * The single SQS work queue and its DLQ (ADR-0008 amendment, LLD section
 * 15), plus the Lambda worker that consumes it. Every message carries a
 * `MessageType` attribute and the worker routes on it, so new kinds of work
 * add a handler, not a queue. Every SQS trigger long-polls even when idle and
 * those receives count toward SQS's free requests, so a separate queue is
 * added only when a job needs its own backpressure or concurrency limit.
 *
 * The worker reaches Neon through the pooled endpoint without a VPC
 * (ADR-0022), as `promarket_platform`, for the one job that needs the database:
 * the daily 10-studio tripwire (docs/26 section 10.2). EventBridge Scheduler
 * sends that message through its universal `sqs:sendMessage` target, the one
 * Scheduler target that can set the `MessageType` attribute. Where alarms
 * email the owner, the worker may publish to the existing alarm topic, named
 * here rather than imported so this stack does not depend on Observability.
 */
export class MessagingStack extends Stack {
  public readonly workQueue: SecureQueue;
  public readonly workerFunction: ProMarketFunction;

  constructor(scope: Construct, id: string, props: MessagingStackProps) {
    super(scope, id, props);
    const { config } = props;

    this.workQueue = new SecureQueue(this, "WorkQueue", config, {
      queueName: resourceName(config, "work"),
      component: "messaging-work",
      consumerTimeoutSeconds: config.lambda.workerTimeoutSeconds,
    });

    this.workerFunction = new ProMarketFunction(this, "OutboxWorkerFunction", config, {
      functionName: resourceName(config, "worker-outbox"),
      component: "worker-outbox",
      description: "ProMarket.Worker - consumes the work queue, routing by MessageType",
      code: resolveDotNetLambdaCode("ProMarket.Worker"),
      handler: "ProMarket.Worker::ProMarket.Worker.Function::FunctionHandler",
      memoryMb: config.lambda.workerMemoryMb,
      timeoutSeconds: config.lambda.workerTimeoutSeconds,
      reservedConcurrentExecutions: config.lambda.workerReservedConcurrency,
      environment: {
        ...this.tripwireEnvironment(config),
        // Web push (docs/30 section 8): the worker signs and sends, so it reads both VAPID keys.
        VAPID_PUBLIC_KEY_PARAMETER: pushParameterName(config, "publicKey"),
        VAPID_PRIVATE_KEY_PARAMETER: pushParameterName(config, "privateKey"),
        VAPID_SUBJECT: vapidSubject(config),
      },
    });

    this.workerFunction.function.addEventSource(
      new SqsEventSource(this.workQueue.queue, { reportBatchItemFailures: true, batchSize: 10 }),
    );

    this.addTripwireSchedule(config);

    // Grant by name only: fromStringParameterName would add a deploy-time SSM parameter, and the deploy
    // would fail until someone had written the key (tools/scripts/vapid-keys.mjs).
    StringParameter.fromStringParameterAttributes(this, "VapidPublicKeyParameter", {
      parameterName: pushParameterName(config, "publicKey"),
      forceDynamicReference: true,
    }).grantRead(this.workerFunction.function);
    StringParameter.fromSecureStringParameterAttributes(this, "VapidPrivateKeyParameter", {
      parameterName: pushParameterName(config, "privateKey"),
    }).grantRead(this.workerFunction.function);

    applyStandardTags(this, config, "messaging");
  }

  /** Database and alarm settings for the tripwire; grants follow once the function exists. */
  private tripwireEnvironment(config: ProMarketEnvironmentConfig): Record<string, string> {
    const environment: Record<string, string> = {};
    if (config.neon.pooledHost !== undefined && config.neon.databaseName !== undefined) {
      environment.DATABASE_HOST = config.neon.pooledHost;
      environment.DATABASE_NAME = config.neon.databaseName;
      environment.DATABASE_PLATFORM_PASSWORD_PARAMETER = databaseParameterName(config, "platformPassword");
    }

    if (config.observability.alarmNotificationsEnabled) {
      environment.ALARM_TOPIC_ARN = this.alarmTopicArn(config);
    }

    return environment;
  }

  private addTripwireSchedule(config: ProMarketEnvironmentConfig): void {
    const worker = this.workerFunction.function;
    if (config.neon.pooledHost !== undefined) {
      StringParameter.fromSecureStringParameterAttributes(this, "PlatformPasswordParameter", {
        parameterName: databaseParameterName(config, "platformPassword"),
      }).grantRead(worker);
    }

    if (config.observability.alarmNotificationsEnabled) {
      worker.addToRolePolicy(
        new PolicyStatement({ actions: ["sns:Publish"], resources: [this.alarmTopicArn(config)] }),
      );
    }

    const role = new Role(this, "TripwireScheduleRole", {
      assumedBy: new ServicePrincipal("scheduler.amazonaws.com", {
        conditions: { StringEquals: { "aws:SourceAccount": config.accountId } },
      }),
      description: "Lets EventBridge Scheduler put the daily tripwire message on the work queue",
    });
    this.workQueue.queue.grantSendMessages(role);

    new CfnSchedule(this, "TripwireSchedule", {
      name: resourceName(config, "tripwire"),
      description: "Daily 10-studio check (docs/26 section 10.2, ADR-0021)",
      scheduleExpression: "cron(0 6 * * ? *)",
      scheduleExpressionTimezone: "Asia/Jerusalem",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage",
        roleArn: role.roleArn,
        input: Stack.of(this).toJsonString({
          QueueUrl: this.workQueue.queue.queueUrl,
          MessageBody: "{}",
          MessageAttributes: { MessageType: { DataType: "String", StringValue: "tripwire.check" } },
        }),
        retryPolicy: { maximumRetryAttempts: 0 },
      },
    });

    // The daily retention job (night board #136, B4): old finished invitations and inbox items go. Second schedule,
    // still inside the free tier.
    new CfnSchedule(this, "RetentionDailySchedule", {
      name: resourceName(config, "retention-daily"),
      description: "Daily retention: old finished invitations and inbox items are deleted (docs/20 section 9)",
      scheduleExpression: "cron(45 3 * * ? *)",
      scheduleExpressionTimezone: "Asia/Jerusalem",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage",
        roleArn: role.roleArn,
        input: Stack.of(this).toJsonString({
          QueueUrl: this.workQueue.queue.queueUrl,
          MessageBody: "{}",
          MessageAttributes: { MessageType: { DataType: "String", StringValue: "retention.daily" } },
        }),
        retryPolicy: { maximumRetryAttempts: 1 },
      },
    });

    // The daily billing job (docs/53, task M-9): trial ends, renewals and retries, restriction after the grace,
    // cancellation, the lead guarantee. After midnight Israel time so a renewal date counts the whole day. Free tier.
    new CfnSchedule(this, "BillingDailySchedule", {
      name: resourceName(config, "billing-daily"),
      description: "Daily billing: trial ends, renewals, retries, restriction, cancellation, lead guarantee (docs/53)",
      scheduleExpression: "cron(15 4 * * ? *)",
      scheduleExpressionTimezone: "Asia/Jerusalem",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage",
        roleArn: role.roleArn,
        input: Stack.of(this).toJsonString({
          QueueUrl: this.workQueue.queue.queueUrl,
          MessageBody: "{}",
          MessageAttributes: { MessageType: { DataType: "String", StringValue: "billing.daily" } },
        }),
        retryPolicy: { maximumRetryAttempts: 1 },
      },
    });

    // The hourly delivery tick (docs/30 section 8; day board #176, P5): daytime only, it sends push held by quiet
    // hours. The studio's class and pass reminders it once wrote left with docs/57 SR-7; the name stays so the
    // deployed schedule is updated in place. Each tick wakes Neon for its five-minute minimum, so 15 ticks a day
    // instead of 24 keep the free compute hours. A missed tick is caught by the next one, so no retry. Free tier.
    new CfnSchedule(this, "NotificationRemindersSchedule", {
      name: resourceName(config, "notification-reminders"),
      description: "Hourly 07:00-21:00 notification delivery: push held by quiet hours (docs/30 section 8)",
      scheduleExpression: "cron(0 7-21 * * ? *)",
      scheduleExpressionTimezone: "Asia/Jerusalem",
      flexibleTimeWindow: { mode: "OFF" },
      target: {
        arn: "arn:aws:scheduler:::aws-sdk:sqs:sendMessage",
        roleArn: role.roleArn,
        input: Stack.of(this).toJsonString({
          QueueUrl: this.workQueue.queue.queueUrl,
          MessageBody: "{}",
          MessageAttributes: { MessageType: { DataType: "String", StringValue: "notifications.reminders_hourly" } },
        }),
        retryPolicy: { maximumRetryAttempts: 0 },
      },
    });
  }

  private alarmTopicArn(config: ProMarketEnvironmentConfig): string {
    return `arn:aws:sns:${config.region}:${config.accountId}:${resourceName(config, "alarms")}`;
  }
}
