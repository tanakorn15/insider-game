"use client";

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export function RulesModal({ open, onClose }: RulesModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="กติกาเกม INSIDER"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-ivory text-ink p-5 border-2 border-brass shadow-2xl max-h-[86dvh] overflow-y-auto">
        <div className="flex justify-between items-center border-b border-ink/15 pb-2">
          <h3 className="font-heading text-lg font-bold">📖 กติกาเกม INSIDER</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดกติกา"
            className="min-w-[44px] min-h-[44px] rounded-full bg-ink/10 hover:bg-ink/20 font-bold text-sm"
          >
            ✕
          </button>
        </div>

        <div className="text-sm leading-relaxed mt-3 flex flex-col gap-2.5 font-body">
          <div>
            <strong>1. บทบาทลับ (4–8 คน):</strong>
            <br />• <strong>👑 Master (1 คน):</strong> รู้คำลับ ตอบได้แค่{" "}
            <em>ใช่ / ไม่ใช่ / ไม่รู้</em>
            <br />• <strong>👁️ Insider (1 คน):</strong> แอบรู้คำลับ
            ต้องเนียนช่วยใบ้ให้ทายถูกโดยไม่ให้ถูกจับได้
            <br />• <strong>🔍 Commoner (ที่เหลือ):</strong> ไม่รู้คำลับ
            ช่วยกันถามและจับผิด Insider
          </div>
          <div>
            <strong>2. ช่วงที่ 1 (สืบหาคำลับ):</strong> ถามคำถาม Yes/No
            ในวงพูดคุย (กดค้างที่ไพ่เพื่อแง้มดูคำลับ ปล่อยมือเพื่อคว่ำทันที)
            หากทายถูกให้ Master กด <em>ทายถูกแล้ว!</em> แล้วเลือกชื่อผู้ทาย
          </div>
          <div>
            <strong>3. ช่วงที่ 2 (สอบสวนจับผิด):</strong> นาฬิกาทรายพลิกกลับด้วย{" "}
            <strong>เวลาเท่ากับที่ใช้ทายไป</strong> ทุกคนถกเถียงจับพิรุธ
            แตะวงคำถามน่าสงสัยในบันทึก และแตะป้ายชื่อเพื่อปักหมุด
          </div>
          <div>
            <strong>4. โหวตตัดสิน 2 ขั้น:</strong>
            <br />• <strong>โหวต 1:</strong> สงสัยว่าผู้ทายถูกเป็น Insider หรือไม่?
            (ถ้าเสียงส่วนใหญ่สงสัย เปิดไพ่เฉลยทันที)
            <br />• <strong>โหวต 2:</strong> หากผู้ทายถูกรอด
            ทุกคนชี้ตัวคนอื่นที่คิดว่าเป็น Insider (ห้ามโหวตตัวเอง)
            <br />• <strong>กติกาเสริมกรณีคะแนนเสมอ (Tie-Breaker):</strong>{" "}
            หากโหวต 2 มีผู้ได้คะแนนสูงสุดเสมอกัน ให้{" "}
            <em>ผู้ทายคำถูก</em> เป็นผู้ชี้ขาดในกลุ่มที่เสมอกัน
          </div>
        </div>
      </div>
    </div>
  );
}
