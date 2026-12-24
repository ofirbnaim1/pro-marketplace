namespace ProMarket.Contracts.Api.Account;

/// <summary>`PhoneCodeRequest`: the phone as typed (`050-1234567`, `+972501234567`).</summary>
public sealed record PhoneCodeRequest(string? Phone);

/// <summary>`PhoneChallenge`: a code was sent. `MaskedPhone` like `050-***-4567`; `Channel` `whatsapp` or `local`.</summary>
public sealed record PhoneChallengeResponse(Guid ChallengeId, string MaskedPhone, string Channel, DateTimeOffset ExpiresAt, int ResendAfterSeconds, int CodeLength);

/// <summary>`PhoneVerifyRequest`: the challenge and the six digits.</summary>
public sealed record PhoneVerifyRequest(Guid ChallengeId, string? Code);

/// <summary>`PhoneSession`: tokens shaped like Cognito's, for the apps' session store.</summary>
public sealed record PhoneSessionResponse(string AccessToken, string RefreshToken, int ExpiresIn, string TokenType, bool AccountCreated);

/// <summary>`PhoneRefreshRequest`.</summary>
public sealed record PhoneRefreshRequest(string? RefreshToken);
