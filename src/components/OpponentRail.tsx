"use client";

import type { GameStatus, PublicPlayer } from "@/lib/types";

interface OpponentRailProps {
  players: PublicPlayer[];
  currentPlayerId: string;
  masterId: string | null;
  guesserId: string | null;
  pingedPlayerId: string | null;
  pingActive: boolean;
  status: GameStatus;
  voteASubmittedIds: string[];
  voteBSubmittedIds: string[];
  privateMemos: Record<string, "suspect" | "cleared">;
  onCycleMemo: (playerId: string) => void;
}

export function OpponentRail({
  players,
  currentPlayerId,
  masterId,
  guesserId,
  pingedPlayerId,
  pingActive,
  status,
  voteASubmittedIds,
  voteBSubmittedIds,
  privateMemos,
  onCycleMemo,
}: OpponentRailProps) {
  return (
    <div className="opponent-arc">
      {players.map((p, idx) => {
        const isMaster = p.id === masterId;
        const isGuesser =
          status !== "phase1" && p.id === guesserId;
        const isPing = pingActive && p.id === pingedPlayerId;
        const memo = privateMemos[p.id];
        const hasVoted =
          (status === "voteA" && voteASubmittedIds.includes(p.id)) ||
          (status === "voteB" && voteBSubmittedIds.includes(p.id));

        const cls = [
          "seat-assembly",
          isPing ? "is-pinging" : "",
          memo === "suspect" ? "is-memo-suspect" : "",
          memo === "cleared" ? "is-memo-cleared" : "",
        ]
          .filter(Boolean)
          .join(" ");

        const cardCls = isMaster
          ? "mini-role-card is-master"
          : isGuesser
          ? "mini-role-card is-guesser"
          : "mini-role-card";
        const cardSym = isMaster ? "M" : isGuesser ? "✓" : hasVoted ? "✓" : "✦";

        return (
          <button
            key={p.id}
            type="button"
            className={cls}
            data-arc={idx}
            onClick={() => onCycleMemo(p.id)}
            title={
              p.id === currentPlayerId
                ? `${p.name} (ตัวคุณ) — แตะเพื่อจดความจำส่วนตัว`
                : `แตะเพื่อจดพิรุธส่วนตัวของ ${p.name}`
            }
          >
            <span className="seat-nameplate">
              <span className="opp-avatar">{p.name.charAt(0)}</span>
              <span className="opp-name">{p.name}</span>
              {isPing && (
                <span className="speaking-mic" title="กำลังพูดใน Discord">
                  🎙
                </span>
              )}
              {memo === "suspect" && <span className="memo-tag">!</span>}
              {memo === "cleared" && <span className="memo-tag">✓</span>}
            </span>
            <span className={cardCls} aria-hidden="true">
              {cardSym}
            </span>
          </button>
        );
      })}
    </div>
  );
}
