import type { PronunciationCategory } from "./types";

export const SEED_PRONUNCIATION_EXCEPTIONS: Array<{
  term: string;
  spoken: string;
  category: PronunciationCategory;
}> = [
  { term: "nausea", spoken: "naw zee uh", category: "medical" },
  { term: "nauseous", spoken: "naw shus", category: "medical" },
  { term: "diarrhea", spoken: "dye uh ree uh", category: "medical" },
  { term: "constipation", spoken: "con stih pay shun", category: "medical" },
  { term: "migraine", spoken: "my grain", category: "medical" },
  { term: "seizure", spoken: "see zhur", category: "medical" },
  { term: "seizures", spoken: "see zhurs", category: "medical" },
  { term: "epilepsy", spoken: "eh pi lep see", category: "medical" },
  { term: "asthma", spoken: "az muh", category: "medical" },
  { term: "pneumonia", spoken: "new moan yuh", category: "medical" },
  { term: "anaphylaxis", spoken: "anna fih lack sis", category: "medical" },
  { term: "epinephrine", spoken: "eh pi nef rin", category: "medication" },
  { term: "antibiotic", spoken: "anti bye ott ick", category: "medication" },
  { term: "antibiotics", spoken: "anti bye ott icks", category: "medication" },
  { term: "ibuprofen", spoken: "eye byoo pro fen", category: "medication" },
  { term: "acetaminophen", spoken: "uh see tuh min oh fen", category: "medication" },
  { term: "tylenol", spoken: "tie luh nol", category: "medication" },
  { term: "eczema", spoken: "eck zuh muh", category: "medical" },
  { term: "psoriasis", spoken: "suh rye uh sis", category: "medical" },
  { term: "dysphagia", spoken: "dis fay juh", category: "medical" },
  { term: "aphasia", spoken: "uh fay zhuh", category: "medical" },
  { term: "apnea", spoken: "ap nee uh", category: "medical" },
  { term: "hypoxia", spoken: "high pock see uh", category: "medical" },
  { term: "tachycardia", spoken: "tack ih car dee uh", category: "medical" },
  { term: "bradycardia", spoken: "brad ih car dee uh", category: "medical" },
  { term: "hypertension", spoken: "high per ten shun", category: "medical" },
  { term: "hypotension", spoken: "high po ten shun", category: "medical" },
  { term: "levetiracetam", spoken: "lev eh tear ass eh tam", category: "medication" },
  { term: "aac", spoken: "A A C", category: "aac" },
  { term: "asl", spoken: "A S L", category: "aac" },
  { term: "adhd", spoken: "A D H D", category: "aac" },
  { term: "autism", spoken: "aw tiz um", category: "aac" },
  { term: "autistic", spoken: "aw tis tick", category: "aac" },
  { term: "nonverbal", spoken: "non verbal", category: "aac" },
  { term: "non-verbal", spoken: "non verbal", category: "aac" },
];
