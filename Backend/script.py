from pathlib import Path
import pandas as pd

L = [
	"RPS6KA1",
	"RPS6KA3",
	"RPS6KA2",
	"RPS6KA4",
	"RPS6KA5",
	"PRAG1",
	"RPS6KB1",
]

ALLOWED_TISSUES = {
	"breast",
	"esophagusmucosa",
	"esophagusmuscularis",
	"heart",
	"lung",
	"prostate",
	"skeletalmuscle",
	"skin",
}


def find_profile_files(names, base_dir="."):
	base_path = Path(base_dir)
	expression_dir = base_path / "kinase_expression_profiles"
	centric_dir = base_path / "kinase_centric_data"

	rows = []
	for name in names:
		gene = str(name).strip()
		expression_file = expression_dir / f"{gene}_expression_profile.csv"
		centric_file = centric_dir / f"{gene}_profile.csv"

		rows.append(
			{
				"name": gene,
				"expression_file": str(expression_file) if expression_file.exists() else "",
				"centric_file": str(centric_file) if centric_file.exists() else "",
				"expression_exists": expression_file.exists(),
				"centric_exists": centric_file.exists(),
				"both_exist": expression_file.exists() and centric_file.exists(),
			}
		)

	return pd.DataFrame(rows)


def filter_profile_by_tissues(profile_file, allowed_tissues):
	profile = pd.read_csv(profile_file)
	filtered = profile[profile["tissue"].astype(str).str.strip().str.lower().isin(allowed_tissues)].copy()
	return filtered


if __name__ == "__main__":
	report = find_profile_files(L)

	# Full report for all names in L.
	report.to_csv("L_profile_file_report.csv", index=False)

	# Optional: names where at least one expected file is missing.
	missing = report[~report["both_exist"]].copy()
	missing.to_csv("L_profile_file_missing.csv", index=False)

	for row in report.itertuples(index=False):
		if not row.both_exist:
			continue

		centric_file = Path(row.centric_file)
		centric_output = Path("kinase_centric_data") / f"{row.name}_profile_tissue_filtered.csv"

		centric_filtered = filter_profile_by_tissues(centric_file, ALLOWED_TISSUES)
		centric_filtered.to_csv(centric_output, index=False)

		print(f"Saved: {centric_output}")

	print("Saved: L_profile_file_report.csv")
	print("Saved: L_profile_file_missing.csv")
	print("\nAllowed tissues:")
	print(sorted(ALLOWED_TISSUES))
	print("\nSummary:")
	print(report[["name", "expression_exists", "centric_exists", "both_exist"]])