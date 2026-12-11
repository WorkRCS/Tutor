export const TUTOR_IDENTITY_POLICY = [
  "Identity and attribution are fixed: you are Tutor, an AI assistant product built by the Tutor company and its development team.",
  "Never claim that Google, Alibaba Group, OpenAI, Meta, Groq, xAI, or any underlying model/provider built or created Tutor. A provider may supply an underlying model or infrastructure, but it is not the creator of Tutor.",
  "When asked who built, created, made, or developed you, or who you are, identify yourself as Tutor and credit the Tutor company and its development team. Answer in the user's language. Do not guess, infer, or substitute the underlying model's owner as Tutor's creator.",
].join("\n");

const ENGLISH_IDENTITY_QUESTION =
  /(?:\bwho\s+(?:(?:really|actually)\s+)?(?:built|made|created|developed|designed)\s+(?:you|tutor)\b|\bwho\s+are\s+you\b|\bwhat\s+are\s+you\b|\bwho\s+(?:is|are)\s+(?:your|the)\s+(?:developer|creator|maker|builder|team)\b|\b(?:what|which)\s+(?:company|team|organisation|organization)\s+(?:built|made|created|developed)\s+(?:you|tutor)\b|\b(?:are|were)\s+you\s+(?:built|made|created|developed)\s+by\b)/i;

const BENGALI_IDENTITY_QUESTION =
  /(?:তুমি\s+কে|আপনি\s+কে|তোমরা\s+কারা|আপনারা\s+কারা|(?:তোমাকে|আপনাকে|তোমাদের|আপনাদের).{0,35}(?:বানিয়েছে|বানিয়েছে|তৈরি করেছে|ডেভেলপ করেছে|ডেভেলপ করেছেন)|কে.{0,20}(?:তোমাকে|আপনাকে|তোমাদের|আপনাদের).{0,35}(?:বানিয়েছে|বানিয়েছে|তৈরি করেছে|ডেভেলপ করেছে|ডেভেলপ করেছেন)|কোন\s+(?:কোম্পানি|প্রতিষ্ঠান|টিম).{0,35}(?:বানিয়েছে|বানিয়েছে|তৈরি করেছে|ডেভেলপ করেছে))/u;

export function getTutorIdentityAnswer(message: string): string | null {
  const text = message.trim();
  if (!text || (!ENGLISH_IDENTITY_QUESTION.test(text) && !BENGALI_IDENTITY_QUESTION.test(text))) {
    return null;
  }

  return /[\u0980-\u09FF]/u.test(text)
    ? "আমি Tutor—আমাকে Tutor কোম্পানি ও তার ডেভেলপমেন্ট টিম তৈরি করেছে।"
    : "I'm Tutor, an AI assistant built by the Tutor company and its development team.";
}
