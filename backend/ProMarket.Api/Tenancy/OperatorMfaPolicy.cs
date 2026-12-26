namespace ProMarket.Api.Tenancy;

/// <summary>
/// The operator second factor is always on (SEC-3). `PROMARKET_OPERATOR_MFA=off` switches it off only in a local run
/// (`PROMARKET_ENVIRONMENT=local` outside Lambda, where the stand-in sign-in has no authenticator app); anywhere else the
/// value is ignored and the factor stays required, so a stray variable cannot open the operator console.
/// </summary>
public sealed record OperatorMfaPolicy(bool Required)
{
    public const string Setting = "PROMARKET_OPERATOR_MFA";

    public static OperatorMfaPolicy From(IConfiguration configuration) =>
        new(!(string.Equals(configuration[Setting], "off", StringComparison.OrdinalIgnoreCase) && LocalDevelopment.LocalDevelopmentMode.IsLocal(configuration)));
}

/// <summary>Marks an operator route as sensitive: it needs a second-factor check in the last ten minutes, even for a read (an export).</summary>
public sealed record OperatorStepUpMetadata(string Reason = "sensitive");

public static class OperatorStepUpExtensions
{
    /// <summary>For operator routes that only read but hand over personal data, such as an export.</summary>
    public static TBuilder RequireOperatorStepUp<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder =>
        builder.WithMetadata(new OperatorStepUpMetadata());
}
