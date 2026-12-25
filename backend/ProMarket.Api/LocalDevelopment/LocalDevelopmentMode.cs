namespace ProMarket.Api.LocalDevelopment;

/// <summary>
/// The guard of every development-only adapter (docs/local-run/README.md): local sign-in
/// (<see cref="LocalSignIn"/>) and the file-system picture store (<see cref="LocalFileMediaStore"/>).
/// <para>
/// They switch on only with `PROMARKET_ENVIRONMENT=local` set explicitly and outside Lambda. A switch that is on where
/// the environment is anything else (dev, staging, prod, or not named) stops the API at startup, so a deployed
/// environment can never run them, even if someone sets the variable by mistake.
/// </para>
/// </summary>
public static class LocalDevelopmentMode
{
    public const string EnvironmentName = "local";

    /// <summary>`true` turns on the local sign-in page and token issuer.</summary>
    public const string SignInSwitch = "PROMARKET_LOCAL_SIGN_IN";

    /// <summary>A folder: pictures are kept there instead of S3.</summary>
    public const string MediaDirectory = "MEDIA_LOCAL_DIRECTORY";

    /// <summary>The API's own origin as the browser reaches it, for picture links (default http://localhost:5080).</summary>
    public const string PublicBaseUrl = "PROMARKET_LOCAL_API_URL";

    /// <summary>True only for an explicit `PROMARKET_ENVIRONMENT=local` outside Lambda.</summary>
    public static bool IsLocal(IConfiguration configuration) =>
        configuration["AWS_LAMBDA_FUNCTION_NAME"] is null or ""
        && string.Equals(configuration["PROMARKET_ENVIRONMENT"], EnvironmentName, StringComparison.Ordinal);

    /// <summary>Whether local sign-in is on; throws when it is asked for outside a local run.</summary>
    public static bool SignInEnabled(IConfiguration configuration) =>
        Requested(configuration, SignInSwitch, bool.TryParse(configuration[SignInSwitch], out var on) && on);

    /// <summary>The local picture folder, or null; throws when one is set outside a local run.</summary>
    public static string? MediaDirectoryOf(IConfiguration configuration)
    {
        var directory = configuration[MediaDirectory];
        return Requested(configuration, MediaDirectory, directory is { Length: > 0 }) ? directory : null;
    }

    public static Uri PublicBase(IConfiguration configuration) =>
        new((configuration[PublicBaseUrl] is { Length: > 0 } url ? url : "http://localhost:5080").TrimEnd('/') + "/");

    private static bool Requested(IConfiguration configuration, string name, bool requested)
    {
        if (requested && !IsLocal(configuration))
        {
            throw new InvalidOperationException(
                $"{name} is for local development only: it needs PROMARKET_ENVIRONMENT=local and must never be set in a deployed environment.");
        }

        return requested;
    }
}
