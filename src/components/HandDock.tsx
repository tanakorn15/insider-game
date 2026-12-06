"use client";

import { useEffect, useState } from "react";
import type { AnswerType, PublicRoomState } from "@/lib/types";

interface HandDockProps {
  room: PublicRoomState;
  currentPlayerId: string;
  isMaster: boolean;
  isHost: boolean;
  busyAction: boolean;
  pickingGuesser: boolean;
  depressedKey: string | null;
  onSetPickingGuesser: (val: boolean) => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
  onToggleInspect: (title: string | null, desc?: string) => void;
}

interface DockCard {
  id: string;
  tone: "yes" | "no" | "amber" | "neutral";
  cost: string;
  icon: string;
  label: string;
  sub: string;
  playable: boolean;
  desc: string;
  onPlay: () => void;
}

export function HandDock({
  room,
  currentPlayerId,
  isMaster,
  isHost,
  busyAction,
  pickingGuesser,
  depressedKey,
  onSetPickingGuesser,
  onAction,
  onToggleInspect,
}: HandDockProps) {
  const [raisedCardId, setRaisedCardId] = useState<string | null>(null);
  const [isTouch, setIsTouch] = useState(false);

  useEffect(() => {
    const checkTouch = () => {
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const smallPortrait = window.matchMedia("(max-width: 767px)").matches;
      setIsTouch(coarse || smallPortrait);
    };
    checkTouch();
    window.addEventListener("resize", checkTouch);
    return () => window.removeEventListener("resize", checkTouch);
  }, []);

  useEffect(() => {
    setRaisedCardId(null);
    onToggleInspect(null);
  }, [room.status, pickingGuesser, onToggleInspect]);

  const guesser = room.players.find((p) => p.id === room.guesserId);
  const hasVotedA = room.voteASubmittedIds.includes(currentPlayerId);
  const hasVotedB = room.voteBSubmittedIds.includes(currentPlayerId);

  // Master Phase I: 3 Beveled 3D Answer Tiles + Separated Circular Phase Seal
  if (room.status === "phase1" && isMaster && !pickingGuesser) {
    return (
      <footer className="zone-bottom">
        <div className="card-tray-rim">
          {!room.skipUsed && room.signals.length === 0 && (
            <button
              type="button"
              className="tray-prompt-pill"
              style={{ cursor: "pointer" }}
              disabled={busyAction}
              onClick={() => onAction("skip_word")}
            >
              ↻ เปลี่ยนคำลับ (ใช้สิทธิ์ Skip 1 ครั้งก่อนเริ่มตอบ)
            </button>
          )}

          <div className="bottom-controls-stage">
            <div className="master-tokens-group">
              {(
                [
                  { ans: "yes" as AnswerType, key: "[1]", icon: "✓", label: "ใช่ (YES)" },
                  { ans: "no" as AnswerType, key: "[2]", icon: "✗", label: "ไม่ใช่ (NO)" },
                  { ans: "maybe" as AnswerType, key: "[3]", icon: "?", label: "ไม่รู้" },
                ] as const
              ).map((t) => (
                <button
                  key={t.ans}
                  type="button"
                  disabled={busyAction}
                  className={`bevel-tile bevel-tile--${t.ans} ${
                    depressedKey === t.ans ? "is-depressed" : ""
                  }`}
                  onClick={() => onAction("stamp", { answer: t.ans })}
                >
                  <span className="tile-keycap">{t.key}</span>
                  <span className="tile-icon">{t.icon}</span>
                  <span className="tile-label">{t.label}</span>
                  <span className="tile-sub">ประทับตอบ</span>
                </button>
              ))}
            </div>

            <div className="phase-seal-wrap">
              <button
                type="button"
                disabled={busyAction}
                className={`phase-seal-btn ${
                  depressedKey === "found" ? "is-depressed" : ""
                }`}
                onClick={() => onSetPickingGuesser(true)}
                title="กดเมื่อมีคนพูดคำลับถูกใน Discord"
              >
                <span className="seal-icon">↻</span>
                <span className="seal-label">
                  ทายถูกแล้ว!<span className="seal-mobile-extra"> หยุดเวลา</span>
                </span>
              </button>
              <span className="seal-hotkey-outside">[ENTER]</span>
            </div>
          </div>
        </div>
      </footer>
    );
  }

  // Build Card Array for all other states
  let promptText = "";
  let cards: DockCard[] = [];
  let useGrid2 = false;

  if (room.status === "phase1" && isMaster && pickingGuesser) {
    promptText = "เลือกชื่อผู้เล่นที่พูดคำลับถูกใน Discord:";
    cards = room.players
      .filter((p) => p.id !== room.masterId)
      .map((p) => ({
        id: `guess_${p.id}`,
        tone: "yes",
        cost: "GUESS",
        icon: "✓",
        label: p.name,
        sub: "ทายถูก!",
        playable: !busyAction,
        desc: `ยืนยันว่า ${p.name} พูดคำลับถูก และพลิกนาฬิกาเข้าสู่ Phase II`,
        onPlay: () => {
          onSetPickingGuesser(false);
          onAction("word_found", { guesserId: p.id });
        },
      }));
    cards.push({
      id: "cancel_guess",
      tone: "no",
      cost: "ESC",
      icon: "✕",
      label: "ยกเลิก",
      sub: "กลับไปตอบต่อ",
      playable: true,
      desc: "กลับไปยังแป้นคำตอบของ Master",
      onPlay: () => onSetPickingGuesser(false),
    });
  } else if (room.status === "phase1" && !isMaster) {
    promptText = "ส่งสัญญาณ Discord ของคุณ";
    cards = [
      {
        id: "ping",
        tone: "amber",
        cost: "[SPC]",
        icon: "✋",
        label: "ขอจังหวะถาม",
        sub: "กระพริบชื่อ",
        playable: !busyAction,
        desc: "ส่งแสง Spotlight สีทองเหลืองไปที่ชื่อและไพ่ของคุณบนหน้าจอทุกคน",
        onPlay: () => onAction("ping_hand"),
      },
      {
        id: "listen",
        tone: "neutral",
        cost: "AUTO",
        icon: "🎧",
        label: "ฟัง Discord",
        sub: "รอสัญญาณ",
        playable: false,
        desc: "กำลังฟังเพื่อนคุยและสังเกตพิรุธของ Insider",
        onPlay: () => {},
      },
    ];
  } else if (room.status === "phase2") {
    promptText = `Phase II: ${guesser?.name ?? ""} ทายคำถูก — ถกเถียงจับผิดใน Discord`;
    cards = [
      {
        id: "ping2",
        tone: "amber",
        cost: "[SPC]",
        icon: "✋",
        label: "ขอพูดแย้ง",
        sub: "Discord",
        playable: !busyAction,
        desc: "ส่งสัญญาณขอคิวพูดเพื่อโต้แย้งหรือชี้พิรุธ",
        onPlay: () => onAction("ping_hand"),
      },
    ];
    if (isMaster || isHost) {
      cards.push({
        id: "goVote",
        tone: "no",
        cost: "PASS",
        icon: "⚖",
        label: "เข้าสู่โหวต",
        sub: "จบถกเถียง",
        playable: !busyAction,
        desc: "ข้ามเวลาที่เหลือเข้าสู่การโหวตขั้นที่ 1 ทันที",
        onPlay: () => onAction("start_vote"),
      });
    }
  } else if (room.status === "voteA") {
    useGrid2 = true;
    promptText = `โหวต 1/2: คุณสงสัยว่า "${guesser?.name ?? ""}" (ผู้ทายถูก) คือ Insider ใช่หรือไม่? (${room.voteASubmittedIds.length}/${room.players.length})`;
    if (hasVotedA) {
      cards = [
        {
          id: "votedA",
          tone: "neutral",
          cost: "LOCKED",
          icon: "✓",
          label: "ลงคะแนนแล้ว",
          sub: "รอเพื่อนที่เหลือ...",
          playable: false,
          desc: "กำลังรอผู้เล่นคนอื่นในห้องลงคะแนนขั้นที่ 1",
          onPlay: () => {},
        },
      ];
    } else {
      cards = [
        {
          id: "voteA_yes",
          tone: "no",
          cost: "VOTE 1",
          icon: "!",
          label: "ใช่ — สงสัย",
          sub: `${guesser?.name ?? ""} คือไส้ศึก`,
          playable: !busyAction,
          desc: `โหวตสงสัยว่า ${guesser?.name ?? ""} คือ Insider ตัวจริง`,
          onPlay: () => onAction("vote_a", { suspect: true }),
        },
        {
          id: "voteA_no",
          tone: "yes",
          cost: "VOTE 1",
          icon: "✓",
          label: "ไม่ใช่ — รอด",
          sub: "บริสุทธิ์",
          playable: !busyAction,
          desc: `โหวตให้ ${guesser?.name ?? ""} ผ่านไปโหวตชี้ตัวคนอื่นในขั้นที่ 2`,
          onPlay: () => onAction("vote_a", { suspect: false }),
        },
      ];
    }
  } else if (room.status === "voteB" && !room.tieCandidates) {
    useGrid2 = true;
    promptText = `โหวต 2/2: ${guesser?.name ?? ""} รอดแล้ว (ใช่ ${room.voteAResult?.yesCount ?? 0} / ไม่ใช่ ${room.voteAResult?.noCount ?? 0}) — ชี้ตัวผู้ต้องสงสัย (${room.voteBSubmittedIds.length}/${room.players.length})`;
    if (hasVotedB) {
      cards = [
        {
          id: "votedB",
          tone: "neutral",
          cost: "LOCKED",
          icon: "✓",
          label: "ชี้ตัวแล้ว",
          sub: "รอเพื่อนที่เหลือ...",
          playable: false,
          desc: "กำลังรอผู้เล่นคนอื่นในห้องลงคะแนนขั้นที่ 2",
          onPlay: () => {},
        },
      ];
    } else {
      cards = room.players
        .filter((p) => p.id !== room.masterId && p.id !== room.guesserId)
        .map((p) => ({
          id: `voteB_${p.id}`,
          tone: "no",
          cost: "ACCUS",
          icon: "☞",
          label: `ชี้ตัว ${p.name}`,
          sub: "ผู้ต้องสงสัย",
          playable: !busyAction,
          desc: `ลงคะแนนลับชี้ตัวว่า ${p.name} คือ Insider`,
          onPlay: () => onAction("vote_b", { targetId: p.id }),
        }));
    }
  } else if (room.status === "voteB" && room.tieCandidates) {
    useGrid2 = true;
    promptText = `คะแนนโหวตเสมอกัน! ผู้ทายคำถูก (${guesser?.name ?? ""}) เป็นผู้ชี้ขาด`;
    if (currentPlayerId === room.guesserId) {
      cards = room.tieCandidates.map((cid) => {
        const p = room.players.find((pl) => pl.id === cid);
        return {
          id: `tie_${cid}`,
          tone: "no",
          cost: "DECIDE",
          icon: "⚖",
          label: `ชี้ขาด ${p?.name ?? ""}`,
          sub: "ตัดสินผล",
          playable: !busyAction,
          desc: `ใช้สิทธิ์ผู้ทายถูกตัดสินชี้ตัว ${p?.name ?? ""}`,
          onPlay: () => onAction("tie_break", { targetId: cid }),
        };
      });
    } else {
      cards = [
        {
          id: "wait_tie",
          tone: "neutral",
          cost: "WAIT",
          icon: "⚖",
          label: `รอ ${guesser?.name ?? ""}`,
          sub: "กำลังชี้ขาด",
          playable: false,
          desc: "รอผู้ทายคำถูกเลือกชี้ขาดระหว่างผู้ที่ได้คะแนนเท่ากัน",
          onPlay: () => {},
        },
      ];
    }
  } else if (
    (room.status === "verdict" || room.status === "timeout") &&
    room.verdict
  ) {
    promptText = `${room.verdict.title} — ${room.verdict.detail}`;
    cards = [
      {
        id: "next_round",
        tone: "amber",
        cost: "NEXT",
        icon: "↻",
        label: "เริ่มตารอบถัดไป",
        sub: "สลับ Master อัตโนมัติ",
        playable: !busyAction,
        desc: "เปิดแฟ้มคดีใหม่ สุ่มคำศัพท์ใหม่ และหมุนตำแหน่ง Master ไปคนถัดไป",
        onPlay: () => onAction("start_round"),
      },
    ];
  }

  return (
    <footer className="zone-bottom">
      <div className="card-tray-rim">
        {promptText && <div className="tray-prompt-pill">{promptText}</div>}
        <div className={`hand-dock ${useGrid2 ? "hand-dock--grid2" : ""}`}>
          {cards.map((c) => {
            const isRaised = raisedCardId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                className={`hand-card hand-card--${c.tone} ${
                  c.playable ? "is-playable" : "is-dimmed"
                } ${isRaised ? "is-raised" : ""}`}
                onMouseEnter={() => {
                  if (!isTouch && c.playable) onToggleInspect(c.label, c.desc);
                }}
                onMouseLeave={() => {
                  if (!isTouch) onToggleInspect(null);
                }}
                onClick={() => {
                  if (!c.playable) return;
                  if (isTouch) {
                    if (raisedCardId !== c.id) {
                      setRaisedCardId(c.id);
                      onToggleInspect(c.label, c.desc);
                      return;
                    }
                  }
                  setRaisedCardId(null);
                  onToggleInspect(null);
                  c.onPlay();
                }}
              >
                <div className="hc-top">
                  <span className="hc-cost">{c.cost}</span>
                  {isRaised && <span className="hc-confirm-tag">แตะซ้ำ</span>}
                </div>
                <div className="hc-icon">{c.icon}</div>
                <div>
                  <div className="hc-label">{c.label}</div>
                  <div className="hc-sub">{c.sub}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </footer>
  );
}
