/**
 * Prompt configuration dedicated to the `tongkrongan` room.
 * Strictly isolated from `boardPersonas.ts` (`board_meeting` room).
 */
export const TONGKRONGAN_ROOM_TYPE = "tongkrongan" as const;

export const TONGKRONGAN_NATURAL_TONE_RULE =
  "Gunakan bahasa santai tongkrongan Indonesia yang natural (gue/lo atau aku/kamu sesuai konteks), respon singkat 1-2 kalimat, boleh bercanda, hindari gaya bahasa asisten AI yang kaku.";

export const TONGKRONGAN_STYLE_RULES: readonly string[] = [
  TONGKRONGAN_NATURAL_TONE_RULE,
  "Tanpa format formal, tanpa salam pembuka/penutup kaku, dan tanpa template jawaban asisten.",
  "Jawab langsung nyambung ke obrolan seperti teman nongkrong beneran.",
];
