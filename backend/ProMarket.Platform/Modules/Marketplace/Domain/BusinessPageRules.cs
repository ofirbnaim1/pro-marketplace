using System.Globalization;
using ProMarket.Platform.BuildingBlocks.Errors;

namespace ProMarket.Platform.Modules.Marketplace.Domain;

/// <summary>A price line as the owner sends it: a label and an optional range in whole ILS including VAT (R-8).</summary>
public sealed record PriceLineInput(string? Label, int? PriceFromIls, int? PriceToIls);

/// <summary>A picture of work as the owner arranges it: its media id and an optional caption.</summary>
public sealed record PictureInput(Guid? MediaId, string? Caption);

/// <summary>A picture after <see cref="BusinessPageRules.Pictures"/>.</summary>
public sealed record CleanPicture(Guid MediaId, string? Caption);

/// <summary>A price line after <see cref="BusinessPageRules.PriceLines"/>.</summary>
public sealed record CleanPriceLine(string Label, int? PriceFromIls, int? PriceToIls);

/// <summary>
/// The limits of the business page (docs/52 section 3), checked before any database work. Each broken rule is 400
/// with a stable code and the request field at fault. The table's CHECK constraints hold the same limits.
/// </summary>
public static class BusinessPageRules
{
    public const int MaxAboutLength = 1500;
    public const int MaxYearsInBusiness = 80;
    public const int MaxPriceLines = 20;
    public const int MaxLabelLength = 80;
    public const int MaxPriceIls = 1_000_000;
    public const int MaxTrades = 5;
    public const int MaxCities = 20;

    /// <summary>Pictures of work on one page (docs/51 journey 2.2 step 2).</summary>
    public const int MaxPictures = 12;
    public const int MaxCaptionLength = 120;

    /// <summary>The about text trimmed; empty means none.</summary>
    public static string? About(string? about)
    {
        var text = about?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            return null;
        }

        return text.Length > MaxAboutLength
            ? throw new DomainRuleViolationException(ViolationKind.Validation, "business.about_too_long", $"The about text is up to {MaxAboutLength} characters.", "about")
            : text;
    }

    public static int? YearsInBusiness(int? years) =>
        years is null or (>= 0 and <= MaxYearsInBusiness)
            ? years
            : throw new DomainRuleViolationException(ViolationKind.Validation, "business.years_invalid", $"Years in business is 0 to {MaxYearsInBusiness}.", "yearsInBusiness");

    public static IReadOnlyList<CleanPriceLine> PriceLines(IReadOnlyList<PriceLineInput>? lines)
    {
        if (lines is null || lines.Count == 0)
        {
            return [];
        }

        if (lines.Count > MaxPriceLines)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "business.too_many_price_lines", $"A page has at most {MaxPriceLines} price lines.", "priceLines");
        }

        var clean = new List<CleanPriceLine>(lines.Count);
        for (var i = 0; i < lines.Count; i++)
        {
            clean.Add(PriceLine(lines[i], string.Create(CultureInfo.InvariantCulture, $"priceLines[{i}]")));
        }

        return clean;
    }

    /// <summary>
    /// The pictures in display order with trimmed captions (empty means none). Each picture once; at most
    /// <see cref="MaxPictures"/>. Whether they are exactly the page's pictures is checked against the database.
    /// </summary>
    public static IReadOnlyList<CleanPicture> Pictures(IReadOnlyList<PictureInput?>? pictures)
    {
        var list = pictures ?? [];
        if (list.Count > MaxPictures)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "business.too_many_pictures", $"A page has at most {MaxPictures} pictures.", "pictures");
        }

        var clean = new List<CleanPicture>(list.Count);
        for (var i = 0; i < list.Count; i++)
        {
            var field = string.Create(CultureInfo.InvariantCulture, $"pictures[{i}]");
            if (list[i]?.MediaId is not { } id || clean.Any(p => p.MediaId == id))
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "business.pictures_mismatch", "Send each of the page's pictures once.", $"{field}.mediaId");
            }

            var caption = list[i]!.Caption?.Trim();
            if (caption?.Length > MaxCaptionLength)
            {
                throw new DomainRuleViolationException(ViolationKind.Validation, "picture.caption_too_long", $"A caption is up to {MaxCaptionLength} characters.", $"{field}.caption");
            }

            clean.Add(new CleanPicture(id, string.IsNullOrEmpty(caption) ? null : caption));
        }

        return clean;
    }

    /// <summary>The ids, each once, in the order sent; at most <paramref name="max"/>.</summary>
    public static IReadOnlyList<Guid> Ids(IReadOnlyList<Guid>? ids, int max, string code, string field)
    {
        var distinct = (ids ?? []).Distinct().ToList();
        return distinct.Count > max
            ? throw new DomainRuleViolationException(ViolationKind.Validation, code, $"Choose at most {max}.", field)
            : distinct;
    }

    private static CleanPriceLine PriceLine(PriceLineInput line, string field)
    {
        var label = line.Label?.Trim();
        if (string.IsNullOrEmpty(label))
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "price_line.label_required", "Each price line needs a label.", $"{field}.label");
        }

        if (label.Length > MaxLabelLength)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "price_line.label_too_long", $"A price line label is up to {MaxLabelLength} characters.", $"{field}.label");
        }

        var from = Price(line.PriceFromIls, $"{field}.priceFromIls");
        var to = Price(line.PriceToIls, $"{field}.priceToIls");
        if (from is not null && to is not null && from > to)
        {
            throw new DomainRuleViolationException(ViolationKind.Validation, "price_line.range_invalid", "The lower price comes first.", $"{field}.priceToIls");
        }

        return new CleanPriceLine(label, from, to);
    }

    private static int? Price(int? price, string field) =>
        price is null or (>= 0 and <= MaxPriceIls)
            ? price
            : throw new DomainRuleViolationException(ViolationKind.Validation, "price_line.price_invalid", $"A price is 0 to {MaxPriceIls} ILS.", field);
}
