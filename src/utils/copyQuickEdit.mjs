// Nov 28 2026 (simpler app): a saved copy as the scanner's detail row, so the card page can
// reuse the scanner's one-tap condition, printing, grading and language buttons.
import { gradingDetails } from "./gradedCopies.mjs";

/** What the one-tap buttons read from a saved copy. */
export function copyDetailsRow(record = {}) {
  const grading = gradingDetails(record);
  return {
    id: record.id,
    condition: record.conditionName || record.condition || "",
    variant: record.variant || record.printing || record.finish || record.cardVariant || "",
    graded: record.graded === true || Object.values(grading).some(Boolean),
    gradingCompany: grading.gradingCompany || "",
    grade: grading.grade || "",
    certificationNumber: grading.certificationNumber || "",
    language: record.language || "",
    matchedProduct: record,
  };
}

const GRADING_KEYS = ["gradingCompany", "grade", "certificationNumber"];

/** True when a change from the buttons touches the grade (company, grade, certificate or "Not graded"). */
export function copyPatchTouchesGrading(patch = {}) {
  return patch.graded === false || GRADING_KEYS.some((key) => Object.hasOwn(patch, key));
}

/** The grading fields a change sets; "Not graded" clears all three. */
export function copyPatchGrading(patch = {}) {
  if (patch.graded === false) return { gradingCompany: "", grade: "", certificationNumber: "" };
  return Object.fromEntries(GRADING_KEYS.filter((key) => Object.hasOwn(patch, key)).map((key) => [key, String(patch[key] ?? "").trim()]));
}
