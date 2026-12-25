"""Count selected UsTaxes records without displaying taxpayer or document values."""

import argparse
import json
from pathlib import Path
import re

CATEGORIES = {
    "w2s": "W-2",
    "f1098es": "1098-E",
    "estimatedTaxes": "Estimated payments",
    "realEstate": "Rental properties",
    "f3921s": "3921",
    "scheduleK1Form1065s": "1065 K-1",
    "healthSavingsAccounts": "HSA",
    "individualRetirementArrangements": "IRA",
}
TYPES = ("INT", "DIV", "B", "R", "SSA", "DA")


def rows(obj, key):
    records = obj[key]
    if not isinstance(records, list) or not all(isinstance(r, dict) for r in records):
        raise ValueError
    return records


def inventory(data, year):
    active = data["activeYear"]
    if not isinstance(active, str) or not re.fullmatch(r"Y20[0-9]{2}", active):
        raise ValueError
    if not isinstance(data.get(active), dict):
        raise ValueError
    key = "Y" + year
    if key not in data:
        raise LookupError
    info = data[key]
    person = info["taxPayer"]
    if not isinstance(person, dict):
        raise ValueError
    counts = {
        name: len(rows(info, field))
        for field, name in CATEGORIES.items()
        if field == "w2s" or field in info
    }
    forms = rows(info, "f1099s")
    counts["1099 total"] = len(forms)
    types = [form.get("type") for form in forms]
    for code in TYPES:
        if code in types:
            counts["1099-" + code] = types.count(code)
    unknown = sum(code not in TYPES for code in types)
    if unknown:
        counts["1099 unrecognized type"] = unknown
    return {
        "requested_year": year,
        "active_year_in_backup": active[1:],
        "primary_record_present": bool(person.get("primaryPerson")),
        "filing_status_present": bool(person.get("filingStatus")),
        "selected_record_counts": counts,
        "shared_asset_count_all_years": len(rows(data, "assets")),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("--year", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"20[0-9]{2}", args.year):
        parser.error("Use a four-digit year such as 2025.")
    try:
        with args.backup.open(encoding="utf-8-sig") as source:
            report = inventory(json.load(source), args.year)
    except OSError:
        parser.exit(1, "Cannot read the local file. Check its path and permissions.\n")
    except (ValueError, TypeError, KeyError, RecursionError, AttributeError):
        parser.exit(
            1, "Unrecognized backup. Use a UsTaxes Save data to file JSON export.\n"
        )
    except LookupError:
        parser.exit(1, "Requested year absent. No other year was substituted.\n")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
