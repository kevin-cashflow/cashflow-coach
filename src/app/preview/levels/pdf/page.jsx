"use client";

// 부의 6계단 — PDF 미리보기 (실제 Storybook PDF 생성 확인용)
// 예시 게임으로 실제 PDF를 만들어 내려받습니다. 앱의 '내 기록 → PDF'와 같은 렌더러입니다.

import { useMemo, useState } from "react";
import { adaptGameToStorybook } from "@/components/pdf/debriefDataAdapter";
import { computeFinancialSnapshot, diagnoseFinancialLevel } from "@/components/CashflowCoachingSim";

const mkTurn = (turn, cellType, card, action, dealType) => ({
  turn,
  cellType: cellType || dealType,
  dealType: dealType || cellType,
  action: action || null,
  card: card || null,
});

const SAMPLE_TURNS = [
  mkTurn(1, "PAYDAY"),
  mkTurn(2, "SMALL_DEAL", { sub: "2/1 주택", price: "$50,000", down: "$5,000", cf: "$100", roi: "8%" }, "pass"),
  mkTurn(3, "DOODAD", { sub: "새 차", amount: "$4,900" }, null),
  mkTurn(4, "PAYDAY"),
  mkTurn(5, "SMALL_DEAL", { sub: "3/2 주택", price: "$80,000", down: "$8,000", cf: "$220", roi: "12%" }, "buy"),
  mkTurn(6, "BABY"),
  mkTurn(7, "BIG_DEAL", { sub: "아파트 8세대", price: "$250,000", down: "$25,000", cf: "$680", roi: "9%" }, "pass"),
  mkTurn(8, "PAYDAY"),
  mkTurn(9, "MARKET", { sub: "3/2 주택", sell: "$96,000" }, "sell"),
  mkTurn(10, "SMALL_DEAL", { sub: "테슬라", price: "$10", cf: "$0" }, "buy"),
  mkTurn(11, "DOODAD", { sub: "명품 가방", amount: "$1,500" }, null),
  mkTurn(12, "PAYDAY"),
  mkTurn(13, "BIG_DEAL", { sub: "프랜차이즈 카페", price: "$180,000", down: "$30,000", cf: "$900", roi: "15%" }, "buy"),
  mkTurn(14, "CHARITY", { sub: "기부", cost: "$480" }, "charity_yes"),
  mkTurn(15, "PAYDAY"),
  mkTurn(16, "SMALL_DEAL", { sub: "2/1 주택", price: "$55,000", down: "$6,000", cf: "$140", roi: "10%" }, "pass"),
  mkTurn(17, "DOODAD", { sub: "여행", amount: "$3,000" }, null),
  mkTurn(18, "PAYDAY"),
  mkTurn(19, "BIG_DEAL", { sub: "상가 건물", price: "$320,000", down: "$40,000", cf: "$1,100", roi: "11%" }, "pass"),
  mkTurn(20, "PAYDAY"),
];

const SAMPLE_GAME = {
  playerName: "케빈",
  job: "교사",
  turnCount: 20,
  date_time: Date.now(),
  turnLog: SAMPLE_TURNS,
  assets: {
    부동산: [{ name: "3/2 주택", value: 96000, cf: 320 }],
    사업: [{ name: "프랜차이즈 카페", value: 180000, cf: 760 }],
    주식: [{ name: "테슬라", value: 3000, cf: 300 }],
  },
  cash: 12400,
  totalCF: 1380,
  passiveIncome: 1380,
  expense: 3700,
  escaped: false,
};

export default function LevelsPdfPreviewPage() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const data = useMemo(() => {
    // 스냅샷 계산은 배열 자산을, PDF 어댑터는 목록형 자산을 받는다
    const flatAssets = Object.values(SAMPLE_GAME.assets).flat();
    const fin = computeFinancialSnapshot({
      ...SAMPLE_GAME,
      assets: flatAssets,
      totalExpense: SAMPLE_GAME.expense,
    });
    const level = {
      ...diagnoseFinancialLevel({
        passiveIncome: fin.passiveIncome,
        totalExpense: fin.totalExpense,
        cash: fin.cash,
        assets: fin.assets,
        bankLoan: fin.bankLoan,
        jobName: fin.jobName,
      }),
      snapshot: fin,
    };
    return adaptGameToStorybook({ ...SAMPLE_GAME, financialLevel: level });
  }, []);

  const handleDownload = async () => {
    setBusy(true);
    setMsg("");
    try {
      const mod = await import("@/components/pdf/DebriefStorybookPDF");
      await mod.downloadStorybookPDF(data, { filename: `부의6계단_미리보기_${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}.pdf` });
      setMsg("PDF를 만들었습니다. 브라우저 다운로드 폴더를 확인하세요.");
    } catch (e) {
      setMsg(`PDF 생성 실패: ${e?.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={{ minHeight: "100vh", background: "var(--bg)", padding: "20px 16px 40px" }}>
      <div style={{ maxWidth: 430, margin: "0 auto" }}>
        <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.14em", color: "var(--text-3)" }}>
          CASHFLOW COACH · PDF PREVIEW
        </div>
        <h1 style={{ fontSize: 21, fontWeight: 900, color: "var(--text-1)", margin: "3px 0 6px", letterSpacing: "-0.5px" }}>
          부의 6계단 — PDF 미리보기
        </h1>
        <p style={{ fontSize: 12, color: "var(--text-2)", lineHeight: 1.7 }}>
          앱의 ‘내 기록 → PDF 리포트’와 같은 렌더러로 예시 게임을 만듭니다. 6계단 페이지가 어떻게
          인쇄되는지 확인하는 용도입니다.
        </p>
        <button
          type="button"
          onClick={handleDownload}
          disabled={busy}
          style={{
            marginTop: 12,
            padding: "12px 18px",
            borderRadius: 12,
            border: "none",
            background: busy ? "#C9BFA9" : "#23303B",
            color: "#FFFDF7",
            fontSize: 13,
            fontWeight: 800,
            cursor: busy ? "progress" : "pointer",
          }}
        >
          {busy ? "PDF 만드는 중…" : "예시 PDF 만들기"}
        </button>
        {msg ? (
          <p style={{ marginTop: 10, fontSize: 11.5, color: "var(--text-2)" }}>{msg}</p>
        ) : null}
      </div>
    </main>
  );
}
