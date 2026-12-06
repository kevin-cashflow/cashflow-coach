"use client";

// 부의 6계단 — 화면 미리보기 (2026-12-06 개편 확인용)
// 실제 앱과 같은 컴포넌트(WealthLevelSection)를 샘플 게임 데이터로 그립니다.
// 검색 노출은 하지 않습니다(robots noindex는 layout에서).

import { useMemo } from "react";
import { WealthLevelSection } from "@/components/WealthLevelSection";
import { computeFinancialSnapshot, diagnoseFinancialLevel } from "@/components/CashflowCoachingSim";

const SAMPLE_GAME = {
  job: "교사",
  salary: 3300,
  babies: 1,
  cash: 12400,
  bankLoan: 0,
  loanInterest: 0,
  totalExpense: 3200,
  totalCF: 1150,
  passiveIncome: 1150,
  finalCF: 1150,
  assets: [
    { name: "2/1 주택", type: "부동산", cf: 320 },
    { name: "3/2 주택", type: "부동산", cf: 530 },
    { name: "테슬라", type: "주식", cf: 300 },
  ],
};

export default function LevelsPreviewPage() {
  const level = useMemo(() => {
    const fin = computeFinancialSnapshot(SAMPLE_GAME);
    return {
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
  }, []);

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--bg)",
        padding: "18px 14px 40px",
      }}
    >
      <div style={{ maxWidth: 375, margin: "0 auto" }}>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.14em", color: "var(--text-3)" }}>
            CASHFLOW COACH · PREVIEW
          </div>
          <h1 style={{ fontSize: 21, fontWeight: 900, color: "var(--text-1)", letterSpacing: "-0.5px", margin: "3px 0 4px" }}>
            부의 6계단 — 화면 미리보기
          </h1>
          <p style={{ fontSize: 11.5, color: "var(--text-2)", lineHeight: 1.65, margin: 0 }}>
            실제 디브리핑에 나오는 그 화면입니다. 지금은 예시 게임(3계단)으로 그렸습니다.
            이 화면은 모바일 375px 폭 그대로입니다. 글자 겹침·잘림이 없는지 이 폭에서 확인합니다.
          </p>
        </div>

        <WealthLevelSection financialLevel={level} />

        <div
          style={{
            marginTop: 14,
            padding: "11px 13px",
            borderRadius: 12,
            border: "1px dashed var(--border)",
            background: "var(--surface-2)",
            fontSize: 10.5,
            color: "var(--text-2)",
            lineHeight: 1.65,
          }}
        >
          실제 화면에서는 이번 판의 기록(자산·현금흐름·지출·비상금)으로 계산한 값이 들어갑니다.
          PDF 디브리핑에도 같은 계단 구조가 한 페이지로 들어갑니다.
        </div>
      </div>
    </main>
  );
}
