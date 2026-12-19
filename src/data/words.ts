import type { DeckId, SpecificDeckId, WordEntry } from "@/lib/types";

export const SPECIFIC_DECK_IDS: SpecificDeckId[] = [
  "everyday",
  "thai",
  "places",
  "black",
];

export const DECK_LABELS: Record<DeckId, { name: string; desc: string }> = {
  all: { name: "รวมทุกหมวด", desc: "ผสมคำศัพท์ทุกแนว (แนะนำ)" },
  everyday: { name: "ข้าวของในชีวิต", desc: "สิ่งของจับต้องได้ ถามง่าย สนุกไว" },
  thai: { name: "วัฒนธรรมไทย & ป๊อป", desc: "ของกิน วิถีชีวิต และเรื่องใกล้ตัวคนไทย" },
  places: { name: "สถานที่ & ปรากฏการณ์", desc: "บริบท เวลา และเหตุการณ์" },
  black: { name: "แฟ้มดำ (ระดับยาก)", desc: "นามธรรม-ก้ำกึ่ง จับพิรุธมันส์สุด" },
};

export const WORD_BANK: WordEntry[] = [
  // 1. Everyday Things
  { word: "คัตเตอร์", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ไม้แขวนเสื้อ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "สายชาร์จ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "แหนบ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ฟองน้ำล้างจาน", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ปลั๊กพ่วง", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ร่มพับ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ถุงชา", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "คลิปหนีบกระดาษ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "เทปใส", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "เครื่องปิ้งขนมปัง", deck: "everyday", category: "เครื่องใช้ไฟฟ้า" },
  { word: "กรรไกรตัดเล็บ", deck: "everyday", category: "ข้าวของเครื่องใช้" },
  { word: "ยางลบ", deck: "everyday", category: "เครื่องเขียน" },
  { word: "ลิปมัน", deck: "everyday", category: "ของใช้ส่วนตัว" },
  { word: "ผ้าปิดตา", deck: "everyday", category: "ของใช้ส่วนตัว" },
  { word: "ไฟฉาย", deck: "everyday", category: "อุปกรณ์" },
  { word: "แม่กุญแจ", deck: "everyday", category: "อุปกรณ์" },
  { word: "ที่เปิดขวด", deck: "everyday", category: "ของใช้ในครัว" },
  { word: "กระติกน้ำร้อน", deck: "everyday", category: "เครื่องใช้ไฟฟ้า" },
  { word: "พัดลมตั้งโต๊ะ", deck: "everyday", category: "เครื่องใช้ไฟฟ้า" },
  { word: "นาฬิกาปลุก", deck: "everyday", category: "ของใช้ส่วนตัว" },
  { word: "แว่นกันแดด", deck: "everyday", category: "แฟชั่น" },
  { word: "หมอนข้าง", deck: "everyday", category: "เครื่องนอน" },
  { word: "ไม้กวาดดอกหญ้า", deck: "everyday", category: "งานบ้าน" },
  { word: "เครื่องดูดฝุ่น", deck: "everyday", category: "เครื่องใช้ไฟฟ้า" },
  { word: "แก้วเก็บความเย็น", deck: "everyday", category: "ของใช้ส่วนตัว" },
  { word: "บัตรประชาชน", deck: "everyday", category: "เอกสาร" },
  { word: "กระเป๋าตังค์", deck: "everyday", category: "ของใช้ส่วนตัว" },
  { word: "หูฟังไร้สาย", deck: "everyday", category: "ไอที" },
  { word: "คีย์บอร์ด", deck: "everyday", category: "ไอที" },
  { word: "เม้าส์", deck: "everyday", category: "ไอที" },
  { word: "พาวเวอร์แบงค์", deck: "everyday", category: "ไอที" },
  { word: "พลาสเตอร์ยา", deck: "everyday", category: "สุขภาพ" },
  { word: "ปรอทวัดไข้", deck: "everyday", category: "สุขภาพ" },
  { word: "ไม้จิ้มฟัน", deck: "everyday", category: "ของใช้ในโต๊ะอาหาร" },
  { word: "ตะเกียบ", deck: "everyday", category: "ของใช้ในโต๊ะอาหาร" },
  { word: "ช้อนส้อม", deck: "everyday", category: "ของใช้ในโต๊ะอาหาร" },
  { word: "เขียง", deck: "everyday", category: "ของใช้ในครัว" },
  { word: "กระทะเทฟลอน", deck: "everyday", category: "ของใช้ในครัว" },
  { word: "ไมโครเวฟ", deck: "everyday", category: "เครื่องใช้ไฟฟ้า" },

  // 2. Thai Pulse & Culture
  { word: "หมูกระทะ", deck: "thai", category: "อาหารไทย" },
  { word: "ยาดม", deck: "thai", category: "ของคู่กายคนไทย" },
  { word: "บัตรคิว", deck: "thai", category: "ชีวิตประจำวัน" },
  { word: "พวงมาลัย", deck: "thai", category: "วัฒนธรรมไทย" },
  { word: "วินมอเตอร์ไซค์", deck: "thai", category: "การเดินทาง" },
  { word: "ขันน้ำ", deck: "thai", category: "ของใช้ไทย" },
  { word: "รถพุ่มพวง", deck: "thai", category: "วิถีชีวิต" },
  { word: "ผีถ้วยแก้ว", deck: "thai", category: "ความเชื่อ" },
  { word: "ส้มตำ", deck: "thai", category: "อาหารไทย" },
  { word: "ชานมไข่มุก", deck: "thai", category: "เครื่องดื่ม" },
  { word: "ข้าวเหนียวมะม่วง", deck: "thai", category: "ขนมไทย" },
  { word: "ทุเรียน", deck: "thai", category: "ผลไม้" },
  { word: "ลูกชิ้นปิ้ง", deck: "thai", category: "สตรีทฟู้ด" },
  { word: "น้ำปลาพริก", deck: "thai", category: "เครื่องปรุง" },
  { word: "ต้มยำกุ้ง", deck: "thai", category: "อาหารไทย" },
  { word: "หมูปิ้ง", deck: "thai", category: "สตรีทฟู้ด" },
  { word: "รถตุ๊กตุ๊ก", deck: "thai", category: "การเดินทาง" },
  { word: "เรือหางยาว", deck: "thai", category: "การเดินทาง" },
  { word: "วันสงกรานต์", deck: "thai", category: "เทศกาล" },
  { word: "วันลอยกระทง", deck: "thai", category: "เทศกาล" },
  { word: "ศาลพระภูมิ", deck: "thai", category: "ความเชื่อ" },
  { word: "หวยใต้ดิน", deck: "thai", category: "วัฒนธรรม" },
  { word: "ลอตเตอรี่", deck: "thai", category: "วัฒนธรรม" },
  { word: "เสื่อน้ำมัน", deck: "thai", category: "ของใช้ในบ้าน" },
  { word: "มุ้งลวด", deck: "thai", category: "ของใช้ในบ้าน" },
  { word: "พัดลมไอน้ำ", deck: "thai", category: "เครื่องใช้ไฟฟ้า" },
  { word: "ตักบาตร", deck: "thai", category: "ประเพณี" },
  { word: "ปาท่องโก๋", deck: "thai", category: "อาหารเช้า" },
  { word: "ชาไทย", deck: "thai", category: "เครื่องดื่ม" },
  { word: "กระติบข้าวเหนียว", deck: "thai", category: "ของใช้ไทย" },
  { word: "ครกสาก", deck: "thai", category: "ของใช้ในครัว" },
  { word: "ก๋วยเตี๋ยวเรือ", deck: "thai", category: "อาหารไทย" },
  { word: "ตลาดนัดกลางคืน", deck: "thai", category: "สถานที่" },
  { word: "หมอชิต", deck: "thai", category: "สถานที่" },
  { word: "รถไฟฟ้า", deck: "thai", category: "การเดินทาง" },
  { word: "ปลาร้า", deck: "thai", category: "เครื่องปรุง" },
  { word: "ยาหม่อง", deck: "thai", category: "ของคู่กายคนไทย" },
  { word: "ผ้าขาวม้า", deck: "thai", category: "ของใช้ไทย" },
  { word: "ธูปเทียน", deck: "thai", category: "ความเชื่อ" },
  { word: "เซียมซี", deck: "thai", category: "ความเชื่อ" },

  // 3. Places & Moments
  { word: "ทางม้าลาย", deck: "places", category: "บนท้องถนน" },
  { word: "ไฟแดง", deck: "places", category: "บนท้องถนน" },
  { word: "ดาดฟ้า", deck: "places", category: "สถานที่" },
  { word: "ห้องซ้อมดนตรี", deck: "places", category: "สถานที่" },
  { word: "รถติด", deck: "places", category: "เหตุการณ์" },
  { word: "ลิฟต์", deck: "places", category: "สิ่งก่อสร้าง" },
  { word: "บันไดเลื่อน", deck: "places", category: "สิ่งก่อสร้าง" },
  { word: "ร้านสะดวกซื้อ", deck: "places", category: "สถานที่" },
  { word: "ห้องน้ำสาธารณะ", deck: "places", category: "สถานที่" },
  { word: "สนามบิน", deck: "places", category: "สถานที่" },
  { word: "โรงภาพยนตร์", deck: "places", category: "สถานที่" },
  { word: "พิพิธภัณฑ์", deck: "places", category: "สถานที่" },
  { word: "ห้องฉุกเฉิน", deck: "places", category: "สถานที่" },
  { word: "ร้านซักรีด", deck: "places", category: "สถานที่" },
  { word: "คาเฟ่แมว", deck: "places", category: "สถานที่" },
  { word: "ฟิตเนส", deck: "places", category: "สถานที่" },
  { word: "ปั๊มน้ำมัน", deck: "places", category: "สถานที่" },
  { word: "สะพานลอย", deck: "places", category: "บนท้องถนน" },
  { word: "จุดชมวิว", deck: "places", category: "สถานที่" },
  { word: "สวนสนุก", deck: "places", category: "สถานที่" },
  { word: "ไฟดับ", deck: "places", category: "เหตุการณ์" },
  { word: "ฝนตก", deck: "places", category: "ธรรมชาติ" },
  { word: "รุ้งกินน้ำ", deck: "places", category: "ธรรมชาติ" },
  { word: "แผ่นดินไหว", deck: "places", category: "ธรรมชาติ" },
  { word: "สุริยุปราคา", deck: "places", category: "ธรรมชาติ" },
  { word: "พระอาทิตย์ตก", deck: "places", category: "ธรรมชาติ" },
  { word: "น้ำท่วม", deck: "places", category: "เหตุการณ์" },
  { word: "การรับปริญญา", deck: "places", category: "เหตุการณ์" },
  { word: "วันขึ้นปีใหม่", deck: "places", category: "เทศกาล" },
  { word: "ห้องสอบ", deck: "places", category: "สถานที่" },
  { word: "ห้องสมุด", deck: "places", category: "สถานที่" },
  { word: "ลานจอดรถ", deck: "places", category: "สถานที่" },
  { word: "ตู้เอทีเอ็ม", deck: "places", category: "จุดบริการ" },
  { word: "ป้ายรถเมล์", deck: "places", category: "บนท้องถนน" },
  { word: "ทางด่วน", deck: "places", category: "บนท้องถนน" },
  { word: "อู่ซ่อมรถ", deck: "places", category: "สถานที่" },
  { word: "คลินิกทำฟัน", deck: "places", category: "สถานที่" },
  { word: "ค่ายลูกเสือ", deck: "places", category: "สถานที่" },
  { word: "น้ำตก", deck: "places", category: "ธรรมชาติ" },
  { word: "ทะเลทราย", deck: "places", category: "ธรรมชาติ" },

  // 4. Black Dossier (Hard / Ambiguous)
  { word: "ภาพลวงตา", deck: "black", category: "แฟ้มดำ" },
  { word: "เสียงสะท้อน", deck: "black", category: "แฟ้มดำ" },
  { word: "เดจาวู", deck: "black", category: "แฟ้มดำ" },
  { word: "ความลับ", deck: "black", category: "แฟ้มดำ" },
  { word: "แผลเป็น", deck: "black", category: "แฟ้มดำ" },
  { word: "รอยสัก", deck: "black", category: "แฟ้มดำ" },
  { word: "ลิขสิทธิ์", deck: "black", category: "แฟ้มดำ" },
  { word: "กลิ่นฝน", deck: "black", category: "แฟ้มดำ" },
  { word: "เข็มทิศ", deck: "black", category: "แฟ้มดำ" },
  { word: "ฝันร้าย", deck: "black", category: "แฟ้มดำ" },
  { word: "เงา", deck: "black", category: "แฟ้มดำ" },
  { word: "รหัสผ่าน", deck: "black", category: "แฟ้มดำ" },
  { word: "รอยนิ้วมือ", deck: "black", category: "แฟ้มดำ" },
  { word: "สัญญา", deck: "black", category: "แฟ้มดำ" },
  { word: "พยาน", deck: "black", category: "แฟ้มดำ" },
  { word: "คำใบ้", deck: "black", category: "แฟ้มดำ" },
  { word: "กับดัก", deck: "black", category: "แฟ้มดำ" },
  { word: "หน้ากาก", deck: "black", category: "แฟ้มดำ" },
  { word: "ตัวประกัน", deck: "black", category: "แฟ้มดำ" },
  { word: "นาฬิกาทราย", deck: "black", category: "แฟ้มดำ" },
  { word: "ความทรงจำ", deck: "black", category: "แฟ้มดำ" },
  { word: "ข่าวลือ", deck: "black", category: "แฟ้มดำ" },
  { word: "อาการคิดถึงบ้าน", deck: "black", category: "แฟ้มดำ" },
  { word: "ภูมิคุ้มกัน", deck: "black", category: "แฟ้มดำ" },
  { word: "แรงโน้มถ่วง", deck: "black", category: "แฟ้มดำ" },
  { word: "แม่เหล็ก", deck: "black", category: "แฟ้มดำ" },
  { word: "กาลเวลา", deck: "black", category: "แฟ้มดำ" },
  { word: "ด้ายแดง", deck: "black", category: "แฟ้มดำ" },
  { word: "ลายเซ็น", deck: "black", category: "แฟ้มดำ" },
  { word: "บัตรสนเท่ห์", deck: "black", category: "แฟ้มดำ" },
  { word: "จุดบอด", deck: "black", category: "แฟ้มดำ" },
  { word: "คำโกหก", deck: "black", category: "แฟ้มดำ" },
  { word: "อาการเมาค้าง", deck: "black", category: "แฟ้มดำ" },
  { word: "ความอิจฉา", deck: "black", category: "แฟ้มดำ" },
  { word: "ภาพถ่ายเก่า", deck: "black", category: "แฟ้มดำ" },
  { word: "จดหมายลาออก", deck: "black", category: "แฟ้มดำ" },
  { word: "แคปชั่น", deck: "black", category: "แฟ้มดำ" },
  { word: "แจ้งเตือน", deck: "black", category: "แฟ้มดำ" },
  { word: "ประวัติการค้นหา", deck: "black", category: "แฟ้มดำ" },
  { word: "คนแปลกหน้า", deck: "black", category: "แฟ้มดำ" },
];

export function normalizeDecks(
  deck?: DeckId | null,
  decks?: unknown
): SpecificDeckId[] {
  if (Array.isArray(decks)) {
    const valid = Array.from(
      new Set(
        decks.filter(
          (id): id is SpecificDeckId =>
            typeof id === "string" &&
            (SPECIFIC_DECK_IDS as string[]).includes(id)
        )
      )
    );
    if (valid.length > 0) return valid;
  }
  if (deck && deck !== "all" && (SPECIFIC_DECK_IDS as string[]).includes(deck)) {
    return [deck];
  }
  return [...SPECIFIC_DECK_IDS];
}

export function deriveLegacyDeckId(decks: SpecificDeckId[]): DeckId {
  return decks.length === 1 ? decks[0] : "all";
}

export function getWordCountForDecks(decks: SpecificDeckId[]): number {
  const set = new Set(decks);
  return WORD_BANK.filter((w) => set.has(w.deck)).length;
}

export function formatDeckSummary(
  deck: DeckId,
  decks?: SpecificDeckId[]
): string {
  const resolved = normalizeDecks(deck, decks);
  if (resolved.length === SPECIFIC_DECK_IDS.length) {
    return DECK_LABELS.all.name;
  }
  if (resolved.length === 1) {
    return DECK_LABELS[resolved[0]].name;
  }
  const shortNames: Record<SpecificDeckId, string> = {
    everyday: "ข้าวของ",
    thai: "ไทย & ป๊อป",
    places: "สถานที่",
    black: "แฟ้มดำ",
  };
  return resolved.map((id) => shortNames[id]).join(" + ");
}

export function pickRandomWord(
  deckOrDecks: DeckId | SpecificDeckId[],
  usedWords: string[]
): WordEntry {
  const selectedDecks = Array.isArray(deckOrDecks)
    ? normalizeDecks("all", deckOrDecks)
    : normalizeDecks(deckOrDecks);
  const deckSet = new Set(selectedDecks);
  const pool =
    selectedDecks.length === SPECIFIC_DECK_IDS.length
      ? WORD_BANK
      : WORD_BANK.filter((w) => deckSet.has(w.deck));
  const unused = pool.filter((w) => !usedWords.includes(w.word));
  const candidates = unused.length > 0 ? unused : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}
