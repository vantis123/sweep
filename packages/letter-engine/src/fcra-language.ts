/**
 * FCRA Legal Language Library
 *
 * Randomised opening, closing and legal-citation paragraphs for each dispute
 * letter type. Sourced from 50+ real FCRA dispute letters that produced
 * deletions. Each category has 2-4 variants so two letters for the same
 * client never read identically.
 */

export type InternalLetterType =
  | "section_611_initial"
  | "section_611_followup"
  | "section_623_verification"
  | "inquiry_removal"
  | "creditor_direct"
  | "accounts_previously_disputed";

export type ExternalLetterType =
  | "initial"
  | "follow_up"
  | "section_623"
  | "inquiry"
  | "creditor_direct"
  | "aps";

export const LETTER_TYPE_MAP: Record<ExternalLetterType, InternalLetterType> = {
  initial: "section_611_initial",
  follow_up: "section_611_followup",
  section_623: "section_623_verification",
  inquiry: "inquiry_removal",
  creditor_direct: "creditor_direct",
  aps: "accounts_previously_disputed",
};

export const FCRA_LANGUAGE: Record<string, Record<string, string[]>> = {
  section_611_initial: {
    opening: [
      "I am writing to dispute the following inaccurate information that appears on my credit report. I have identified the items listed below as being inaccurate and incomplete, and I am requesting an investigation under my rights provided by the Fair Credit Reporting Act.",
      "I am submitting my dispute letters to reflect upon the accounts and inquiries that are inaccurate and unverifiable reporting on my consumer credit report. Under the Fair Credit Reporting Act, Section 611 (15 U.S.C. § 1681i), I am formally requesting that you investigate and correct the following items.",
    ],
    legal_citations: [
      "Under the Fair Credit Reporting Act, Section 609 (a)(1)(A), you are required by federal law to verify — through the physical verification of the original signed consumer contract — any and all accounts that you post on a credit report.",
      "Under the FCRA, Section 611 (15 U.S.C. § 1681i), you are required to conduct a reasonable reinvestigation to determine whether the disputed information is inaccurate and record the current status of the disputed information, or delete the item from the file.",
      "Pursuant to Section 611(a)(1)(A) of the Fair Credit Reporting Act, 15 U.S.C. § 1681i, I am requesting that you reinvestigate the following items and provide me with the results within 30 days.",
    ],
    account_dispute_reasons: [
      "This account is being reported inaccurately. The balance, payment history, and account status are showing different information in every bureau. It is a clear violation per the FCRA.",
      "I do not recognize this account and I am requesting validation. If you cannot verify this account with the original creditor, it must be removed from my credit report immediately.",
      "The reporting of this account is inaccurate and incomplete. The date of first delinquency, balance, and payment status do not match the original creditor records.",
      "This account contains multiple inaccuracies including incorrect balance, dates, and account status. Under the FCRA, unverified accounts must be removed and if you are unable to provide me proof of this alleged item, then it must be removed immediately.",
    ],
    closing: [
      "I am requesting that these items be investigated and removed from my report. If you cannot verify these accounts within 30 days, they must be deleted per the Fair Credit Reporting Act.",
      "By the provisions of the Fair Credit Reporting Act, I demand that these items be investigated and removed from my report. It is my understanding that you will recheck these items with the source of the information. Under the FCRA, if the source of the information does not verify the item, you are required to remove it.",
      "Please investigate these items and provide me with the results within 30 days as required by law. If these items cannot be verified, I expect them to be promptly deleted from my file.",
    ],
  },

  section_611_followup: {
    opening: [
      "I am writing to follow up on my previous dispute regarding the inaccurate items on my credit report. Despite my prior correspondence, these items continue to report inaccurately and I am requesting an immediate reinvestigation.",
      "This is a follow-up dispute. I previously disputed the items listed below and they were verified as accurate. However, these items continue to contain inaccuracies and inconsistencies across bureaus. I am invoking my right to dispute under the Fair Credit Reporting Act.",
    ],
    legal_citations: [
      "Under FCRA Section 611(a)(6), you must provide me with a description of the procedure used to determine the accuracy and completeness of the information, including the business name, address, and telephone number of any furnisher of information contacted.",
      "Pursuant to 15 U.S.C. § 1681i(a)(1), a reinvestigation is required. Your previous investigation was clearly deficient as the inaccuracies remain. I am requesting that you conduct a thorough and reasonable investigation this time.",
      "Under FCRA Section 611, if you have previously verified these items, I am now requesting that you provide me with the method of verification, the name, address, and phone number of the person contacted at the furnisher, and the documents relied upon to verify.",
    ],
    account_dispute_reasons: [
      "This account was previously disputed and \"verified\" but the inaccuracies persist. The information is still inconsistent across bureaus which proves the investigation was not reasonable.",
      "Your prior investigation was inadequate. Section 807 Violation — Misleading False Reporting. This account continues to report inaccurate information.",
      "I am re-disputing this account because your prior verification was deficient. The account still shows conflicting information between bureaus, which is a clear FCRA violation.",
    ],
    closing: [
      "I am demanding a more thorough investigation. If you cannot provide me with the method of verification and proof that this account is reporting 100% accurately, it must be deleted.",
      "Please note that under FCRA Section 616 and 617, I have the right to sue for non-compliance. I expect a proper reinvestigation and correction within 30 days.",
    ],
  },

  section_623_verification: {
    opening: [
      "I am writing to you directly as the furnisher of information to the consumer reporting agencies. Under the Fair Credit Reporting Act, Section 623 (15 U.S.C. § 1681s-2), you have a legal obligation to report only accurate and complete information.",
      "This letter serves as a formal notice under FCRA Section 623(b) that I am disputing the accuracy of the information you are furnishing to the credit reporting agencies regarding my account.",
    ],
    legal_citations: [
      "Under FCRA Section 623(b)(1), upon receiving notice of a dispute from a consumer reporting agency, you are required to conduct an investigation with respect to the disputed information and report the results back to the CRA.",
      "Pursuant to 15 U.S.C. § 1681s-2(b), you must review all relevant information provided by the consumer reporting agency, complete your investigation within 30 days, and report the results to all CRAs to which you furnished the information.",
      "Under the Fair Debt Collection Practices Act, Section 809(b), you are required to cease collection of any disputed debt until verification is provided to the consumer.",
    ],
    account_dispute_reasons: [
      "The information you are furnishing to the credit bureaus regarding this account is inaccurate. I am requesting that you provide complete verification including the original signed contract, a complete payment history, and proof that you have the legal authority to report this account.",
      "I am disputing the accuracy of this account. I request a written confirmation of the original creditor, the original balance, a complete and accurate payment history, and proof that the statute of limitations has not expired on this account.",
    ],
    closing: [
      "If you are unable to provide the requested verification within 30 days, I demand that you notify each consumer reporting agency to which you have furnished this information to delete it immediately.",
      "Please note that furnishing inaccurate information to consumer reporting agencies is a violation of the FCRA and I reserve my right to pursue legal remedies under Sections 616 and 617.",
    ],
  },

  inquiry_removal: {
    opening: [
      "I am writing to dispute unauthorized inquiries that appear on my credit report. I did not authorize these creditors to pull my credit and these inquiries are negatively impacting my credit score.",
      "I am submitting my dispute letters to reflect upon the accounts and inquiries that are inaccurate and unverifiable reporting on my consumer credit report. The following inquiries were made without my written authorization.",
    ],
    legal_citations: [
      "Under the Fair Credit Reporting Act, Section 604 (15 U.S.C. § 1681b), a credit report may only be obtained for a permissible purpose. I did not authorize these inquiries and no permissible purpose exists.",
      "Pursuant to FCRA Section 611, I am requesting an investigation of these unauthorized inquiries. Under Section 604(a)(3)(F)(i), written consent is required for employment purposes and I did not provide it.",
      "Under FCRA Section 609, I am entitled to know who has accessed my credit file. These inquiries were not authorized by me and must be removed.",
    ],
    inquiry_reasons: [
      "I did not authorize this inquiry. No permissible purpose exists under the FCRA.",
      "This inquiry was made without my written consent. I never applied for credit with this company.",
      "I have no business relationship with this company and did not authorize them to access my credit report.",
    ],
    closing: [
      "Please remove these unauthorized inquiries from my credit report within 30 days. If you cannot provide proof of my written authorization for each inquiry, they must be deleted.",
      "I am requesting the immediate removal of these unauthorized hard inquiries. Under the FCRA, inquiries without permissible purpose must be removed upon dispute.",
    ],
  },

  creditor_direct: {
    opening: [
      "I am writing to you directly to dispute the accuracy and completeness of the information you are reporting to the consumer reporting agencies regarding an account allegedly associated with me.",
      "This letter is a formal notice of dispute under the Fair Credit Reporting Act and the Fair Debt Collection Practices Act regarding the account referenced below.",
    ],
    legal_citations: [
      "Under the FDCPA Section 809(b), upon receipt of this dispute, you must cease all collection activities until you have provided adequate verification of this debt.",
      "Under FCRA Section 623(a)(8)(E), if you cannot verify the accuracy and completeness of the information you are reporting, you must modify, delete, or permanently block the reporting of that information.",
      "Pursuant to 15 U.S.C. § 1692g, you are required to provide validation of this debt including the amount, the name of the original creditor, and proof that you have the authority to collect.",
    ],
    account_dispute_reasons: [
      "I am requesting full validation of this account. Please provide the following: (1) the original signed contract with my signature, (2) a complete and itemized accounting of the balance claimed, (3) proof of your authority to collect, and (4) proof that the statute of limitations has not expired.",
      "I do not recognize this debt and I am requesting complete verification. Alleged Original Creditor Account Number must be validated with original documentation, not a printout of your internal records.",
      "I am disputing the validity of this account. I request a written confirmation of that communication to be sent to the address listed above. Until proper validation is received, I demand all collection activity and credit reporting cease immediately.",
    ],
    closing: [
      "If you are unable to provide complete validation within 30 days, I demand that you delete this account from all credit reporting agencies and cease all collection efforts.",
      "Under the FDCPA, your failure to validate this debt and continued reporting constitutes a violation of federal law. I reserve all rights to pursue legal action.",
    ],
  },

  accounts_previously_disputed: {
    opening: [
      "I am writing to re-dispute accounts that were previously investigated and have come back as \"verified.\" However, these accounts continue to show inaccurate and inconsistent information and I am exercising my right to dispute under the Fair Credit Reporting Act.",
      "This letter serves as a formal re-dispute of accounts that have been previously investigated. The following accounts be verified or removed immediately.",
    ],
    legal_citations: [
      "Under the Fair Credit Reporting Act, Section 609 (a)(1)(A), you are required by federal law to verify — through the physical verification of the original signed consumer contract — any and all accounts that you post on a credit report.",
      "Under the FCRA, unverified accounts must be removed and if you are unable to provide me proof of this alleged item, then it must be removed immediately.",
      "Section 807 Violation — Misleading False Reporting. This late payment being reported is inaccurate and showing different information in every bureau. It is a clear violation per the FCRA.",
      "By the provisions of the Fair Credit Reporting Act, I demand that these items be investigated and removed from my report.",
    ],
    account_dispute_reasons: [
      "This account has been previously disputed and came back as verified, but the reported information still contains inaccuracies. The balance, dates, and status are inconsistent across bureaus.",
      "Your previous investigation was insufficient. I am demanding a more thorough reinvestigation of this account with direct contact to the original creditor.",
      "This account was previously disputed. Despite your \"verification,\" the information remains inaccurate and inconsistent. This constitutes a failure to conduct a reasonable reinvestigation.",
    ],
    closing: [
      "I am requesting a thorough reinvestigation. If these accounts cannot be verified with the original documentation from the furnisher, they must be deleted from my credit report.",
      "Please provide the method of verification used in the previous investigation. If you relied solely on an automated system (e-OSCAR), that does not constitute a reasonable reinvestigation under the FCRA.",
    ],
  },
};

export function pickRandom(arr: string[]): string {
  if (!arr || arr.length === 0) return "";
  return arr[Math.floor(Math.random() * arr.length)]!;
}
