namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>
/// The check digit of an Israeli identity or registration number (ת.ז, ע.מ, ח.פ): nine digits, an older eight-digit
/// number padded with a leading zero. Each digit is multiplied by 1, 2, 1, 2, ... from the left, a two-digit product
/// is reduced to the sum of its digits, and the total must be a multiple of 10. It catches typing mistakes before a
/// number reaches the operator; it does not prove the number exists (the operator still checks the registries).
/// </summary>
public static class IsraeliIdNumber
{
    public static bool IsValid(string? digits)
    {
        if (digits is null || digits.Length is < 8 or > 9 || !digits.All(char.IsAsciiDigit))
        {
            return false;
        }

        var padded = digits.PadLeft(9, '0');
        var total = 0;
        for (var i = 0; i < 9; i++)
        {
            var product = (padded[i] - '0') * (i % 2 == 0 ? 1 : 2);
            total += product > 9 ? product - 9 : product;
        }

        return total % 10 == 0;
    }
}
