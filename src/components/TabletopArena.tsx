"use client";

import { useEffect, useState } from "react";
import { DECK_LABELS, WORD_BANK } from "@/data/words";
import { Hourglass } from "@/components/Hourglass";
import { RoleCard3D } from "@/components/RoleCard3D";
import type { AnswerType, PublicRoomState, SecretRevealResponse } from "@/lib/types";

interface TabletopArenaProps {
  room: PublicRoomState;
  secret: SecretRevealResponse | null;
  remainingSec: number;
  soundEnabled: boolean;
  canPassToVote: boolean;
  onPassToVote: () => void;
  onToggleInspect: (title: string, desc: string) => void;
}

export function TabletopArena({
  room,
  secret,
  remainingSec,
  soundEnabled,
  canPassToVote,
  onPassToVote,
  onToggleInspect,
}: TabletopArenaProps) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [burstSignal, setBurstSignal] = useState<{
    key: number;
    ans: AnswerType;
  } | null>(null);

  useEffect(() => {
    if (!room.lastSignal || room.status !== "phase1") return;
    setBurstSignal({ key: room.lastSignal.num, ans: room.lastSignal.answer });
    const t = setTimeout(() => setBurstSignal(null), 1350);
    return () => clearTimeout(t);
  }, [room.lastSignal, room.status]);

  const deckCount =
    room.deck === "all"
      ? WORD_BANK.length
      : WORD_BANK.filter((w) => w.deck === room.deck).length;

  const isVoteOrVerdict =
    room.status === "vote" ||
    room.status === "verdictSealed" ||
    room.status === "verdictChecked" ||
    room.status === "verdict" ||
    room.status === "timeout";

  const guesser = room.players.find((p) => p.id === room.guesserId);

  let spotlightTag = "ผู้ทายถูก (GUESSER)";
  let spotlightPlayer = guesser ?? null;

  if ((room.status === "verdict" || room.status === "timeout") && room.verdict) {
    const insiderEntry = Object.entries(room.verdict.rolesByPlayerId).find(
      ([, r]) => r === "insider"
    );
    const insiderPlayer = insiderEntry
      ? room.players.find((p) => p.id === insiderEntry[0]) ?? null
      : null;
    spotlightTag =
      room.verdict.winners === "none" ? "หมดเวลา (INSIDER)" : "INSIDER ตัวจริง";
    spotlightPlayer = insiderPlayer ?? guesser ?? null;
  }

  const revealedWord = room.verdict?.word ?? secret?.word ?? "—";
  const revealedCat = room.verdict?.category ?? secret?.category ?? "";

  const burstLabel: Record<AnswerType, string> = {
    yes: "✓ ใช่ (YES)",
    no: "✗ ไม่ใช่ (NO)",
    maybe: "? ไม่รู้",
  };

  const stampSymbol: Record<AnswerType, string> = {
    yes: "✓",
    no: "✗",
    maybe: "?",
  };

  const recentSignals = [...room.signals].reverse().slice(0, 5);

  return (
    <section className="zone-center" aria-label="Unified Tabletop Playmat">
      <div className="central-playmat">
        <span className="playmat-corner-mark mono" aria-hidden="true">
          INSIDER // PLAYMAT
        </span>

        {/* Object 1: Physical Draw Deck Stack */}
        <div className="pm-item pm-deck">
          <span className="slot-caption mono">DRAW DECK</span>
          <div className="deck-stack" title={DECK_LABELS[room.deck].name}>
            <div className="deck-card-top">
              <span className="mono deck-code">DECK</span>
              <strong>{DECK_LABELS[room.deck].name}</strong>
              <small className="mono">{deckCount} ใบ</small>
            </div>
          </div>
        </div>

        {/* Object 2A: Physical Secret Word Card (Phase I & II) */}
        {!isVoteOrVerdict && (
          <div className="pm-item pm-secret">
            <span className="slot-caption mono">SECRET WORD</span>
            <RoleCard3D
              role={secret?.role ?? "commoner"}
              word={secret?.word ?? null}
              category={secret?.category ?? null}
              soundEnabled={soundEnabled}
              onToggleInspect={onToggleInspect}
            />
          </div>
        )}

        {/* Object 2B: Suspect Spotlight + Revealed Word (Vote 1, Vote 2, Verdict) */}
        {isVoteOrVerdict && (
          <div className="pm-item pm-case-summary">
            <span className="slot-caption mono">CASE EVIDENCE</span>
            <div className="case-summary-pair">
              <div className="suspect-spotlight-card">
                <span className="mono spotlight-tag">{spotlightTag}</span>
                <div className="spotlight-avatar">
                  {spotlightPlayer ? spotlightPlayer.name.charAt(0) : "?"}
                </div>
                <strong className="spotlight-name">
                  {spotlightPlayer ? spotlightPlayer.name : "ไม่มีผู้ทายถูก"}
                </strong>
                <span
                  className={`mini-role-card ${
                    room.status === "verdict" || room.status === "timeout"
                      ? "is-master"
                      : "is-guesser"
                  }`}
                  aria-hidden="true"
                >
                  {room.status === "verdict" || room.status === "timeout" ? "!" : "✓"}
                </span>
              </div>

              <div className="revealed-word-card">
                <span className="mono revealed-badge">คำลับที่เฉลย</span>
                <strong className="revealed-word-text">{revealedWord}</strong>
                <span className="revealed-cat">{revealedCat}</span>
              </div>
            </div>
          </div>
        )}

        {/* Object 3: Diegetic Hourglass & Circular Coaster Ring */}
        <Hourglass
          status={room.status}
          remainingSec={remainingSec}
          phase1DurationSec={room.phase1DurationSec}
          phase2DurationSec={room.phase2DurationSec}
          canPassToVote={canPassToVote}
          onPassToVote={onPassToVote}
        />

        {burstSignal && (
          <div key={burstSignal.key} className="table-stamp-burst" aria-live="polite">
            <div className={`stamp-impact stamp-impact--${burstSignal.ans}`}>
              {burstLabel[burstSignal.ans]}
            </div>
          </div>
        )}

        {/* Object 4: Tilted Evidence Notepad (+ Mobile Edge Pill) */}
        <aside
          className={`pm-item pm-notepad ${noteOpen ? "is-open" : ""}`}
          aria-label="Evidence Notepad"
        >
          <button
            type="button"
            className="mobile-note-tab mono"
            onClick={() => setNoteOpen((v) => !v)}
          >
            <span>📋 เปิดหลักฐาน ({room.signals.length})</span>
          </button>

          <div className="evidence-notepad">
            <div className="brass-paperclip" aria-hidden="true" />
            <div className="notepad-head">
              <span className="mono">CASE NOTE // LAST PLAYS</span>
              <span className="mono notepad-ref">
                #{String(room.caseNumber).padStart(3, "0")}
              </span>
            </div>
            <div className="notepad-lines">
              {recentSignals.length === 0 ? (
                <div className="note-empty">ยังไม่มีสัญญาณคำตอบ</div>
              ) : (
                recentSignals.map((s) => (
                  <div key={s.num} className="note-stamp-row">
                    <span className="note-q">Q{s.num}</span>
                    <span className={`note-ink-stamp note-ink-stamp--${s.answer}`}>
                      {stampSymbol[s.answer]}
                    </span>
                    <span className="note-time">{s.timeStr}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
