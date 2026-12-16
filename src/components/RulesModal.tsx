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
            <em>ใช่ / ไม่ใช่ / ไม่รู้</em> และเป็นผู้คุมจังหวะเกมในรอบนั้น
            <br />• <strong>👁️ Insider (1 คน):</strong> แอบรู้คำลับ
            ต้องเนียนช่วยใบ้ให้ทายถูกโดยไม่ให้ถูกจับได้
            <br />• <strong>🔍 Commoner (ที่เหลือ):</strong> ไม่รู้คำลับ
            ช่วยกันถามและจับผิด Insider
          </div>
          <div>
            <strong>2. ช่วงที่ 1 (สืบหาคำลับ):</strong> ถามคำถาม Yes/No
            ในวงพูดคุย (กดค้างหรือแตะเพื่อแง้มดูคำลับ) Master
            เปลี่ยนคำลับได้ 1 ครั้งเฉพาะช่วงเปิดไพ่บทบาท (เมื่อเข้าช่วงที่ 1
            แล้วจะเปลี่ยนคำไม่ได้) หากทายถูกให้ Master กด <em>ทายถูกแล้ว!</em>{" "}
            แล้วเลือกชื่อผู้ทาย
          </div>
          <div>
            <strong>3. ช่วงที่ 2 (เจรจาจับผิด):</strong>{" "}
            ทุกคนถกเถียงจับพิรุธ วงคำถามในบันทึก และปักหมุดผู้ต้องสงสัย{" "}
            <strong>Master</strong> สามารถกด <em>+30 วิ / +1 นาที</em>{" "}
            เพิ่มเวลาเจรจาได้ทั้งระหว่างคุยและหลังหมดเวลา และเป็นคนกด{" "}
            <em>ยืนยันเข้าสู่ Phase Vote</em> เมื่อวงพร้อม
          </div>
          <div>
            <strong>4. โหวตตัดสินรอบเดียว (Single Vote):</strong>
            <br />• ทุกคนชี้ตัวผู้ต้องสงสัยได้ 1 คน (รวมถึงผู้ทายคำถูก
            ยกเว้น Master และห้ามโหวตตัวเอง) ภายในเวลาโหวตที่กำหนด
            <br />• <strong>กรณีคะแนนโหวตเท่ากัน:</strong>{" "}
            ถือว่าจับตัวไม่เด็ดขาด <strong>ฝ่าย Insider ชนะทันที!</strong>
            <br />• <strong>การเปิดเฉลยเป็นขั้นๆ:</strong> หลังโหวตเสร็จ ระบบจะแสดงผลโหวตสูงสุดและใครโหวตใครก่อน แล้วให้{" "}
            <strong>Master กดตรวจผู้ถูกโหวต</strong> (หากโหวตผิดหรือเสมอกันจะแจ้งผลว่า Insider ชนะก่อน แล้วค่อยกดเปิดชื่อ Insider ตัวจริงอีกขั้น!)
          </div>
        </div>
      </div>
    </div>
  );
}
