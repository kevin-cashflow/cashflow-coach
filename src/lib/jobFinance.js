"use client";

/**
 * jobFinance.js — 직업별 재무 프로필 (단일 원천)
 *
 * JOBS: 게임(101/202) 직업 테이블. 직업 선택·디브리핑 지표·페르소나 사분면 역산이
 *       모두 이 표를 함께 쓴다. (2026-12 이전에는 CashflowCoachingSim.jsx 안에만 있어서
 *       디브리핑/페르소나 모듈이 직업 지출을 몰라 P/E가 왜곡됐다.)
 *
 * 헬퍼:
 *   findJob(name)                 직업명 → 프로필 (부분일치 허용)
 *   estimateSalary(name)          직업명 → 월급
 *   estimateTotalExpense(params)  직업·자녀·대출이자로 총지출 추정 (저장본에 totalExpense가 없을 때)
 */

export const JOBS = [
  {
    name:"관리인", salary:1600, cashflow:600, expense:1000, childCost:100, savings:600,
    liabilities: {
      homeMortgage: { principal: 20000, payment: 200 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 4000,  payment: 100 },
      creditCard:   { principal: 3000,  payment: 100 },
    },
  },
  {
    name:"비서", salary:2500, cashflow:800, expense:1700, childCost:100, savings:700,
    liabilities: {
      homeMortgage: { principal: 38000, payment: 400 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 4000,  payment: 100 },
      creditCard:   { principal: 3000,  payment: 100 },
    },
  },
  {
    name:"정비공", salary:2000, cashflow:700, expense:1300, childCost:100, savings:700,
    liabilities: {
      homeMortgage: { principal: 31000, payment: 300 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 3000,  payment: 100 },
      creditCard:   { principal: 3000,  payment: 100 },
    },
  },
  {
    name:"트럭운전사", salary:2500, cashflow:800, expense:1700, childCost:200, savings:800,
    liabilities: {
      homeMortgage: { principal: 38000, payment: 400 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 4000,  payment: 100 },
      creditCard:   { principal: 3000,  payment: 100 },
    },
  },
  {
    name:"배송기사", salary:2900, cashflow:720, expense:2180, childCost:200, savings:400,
    liabilities: {
      homeMortgage: { principal: 40000, payment: 420 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 15000, payment: 300 },
      creditCard:   { principal: 8000,  payment: 260 },
    },
  },
  {
    name:"경찰관", salary:3000, cashflow:1100, expense:1900, childCost:200, savings:500,
    liabilities: {
      homeMortgage: { principal: 46000, payment: 400 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 5000,  payment: 100 },
      creditCard:   { principal: 3000,  payment: 100 },
    },
  },
  {
    name:"간호사", salary:3100, cashflow:1100, expense:2000, childCost:200, savings:500,
    liabilities: {
      homeMortgage: { principal: 47000, payment: 400 },
      schoolLoan:   { principal: 6000,  payment: 100 },
      carLoan:      { principal: 5000,  payment: 100 },
      creditCard:   { principal: 4000,  payment: 200 },
    },
  },
  {
    name:"교사", salary:3300, cashflow:1200, expense:2100, childCost:200, savings:400,
    liabilities: {
      homeMortgage: { principal: 50000, payment: 500 },
      schoolLoan:   { principal: 12000, payment: 100 },
      carLoan:      { principal: 5000,  payment: 100 },
      creditCard:   { principal: 4000,  payment: 200 },
    },
  },
  {
    name:"비즈니스 매니저", salary:4600, cashflow:1600, expense:3000, childCost:300, savings:400,
    liabilities: {
      homeMortgage: { principal: 75000, payment: 700 },
      schoolLoan:   { principal: 12000, payment: 100 },
      carLoan:      { principal: 6000,  payment: 100 },
      creditCard:   { principal: 4000,  payment: 200 },
    },
  },
  {
    name:"공학자", salary:4900, cashflow:1700, expense:3200, childCost:200, savings:400,
    liabilities: {
      homeMortgage: { principal: 75000, payment: 700 },
      schoolLoan:   { principal: 12000, payment: 100 },
      carLoan:      { principal: 7000,  payment: 200 },
      creditCard:   { principal: 5000,  payment: 200 },
    },
  },
  {
    name:"요리사", salary:5300, cashflow:1800, expense:3500, childCost:450, savings:600,
    liabilities: {
      homeMortgage: { principal: 65000, payment: 600 },
      schoolLoan:   { principal: 18000, payment: 150 },
      carLoan:      { principal: 12000, payment: 200 },
      creditCard:   { principal: 8000,  payment: 250 },
    },
  },
  {
    name:"변호사", salary:7500, cashflow:2400, expense:5100, childCost:400, savings:2000,
    liabilities: {
      homeMortgage: { principal: 115000, payment: 1100 },
      schoolLoan:   { principal: 78000,  payment: 300 },
      carLoan:      { principal: 11000,  payment: 200 },
      creditCard:   { principal: 7000,   payment: 200 },
    },
  },
  {
    name:"비행기 조종사", salary:9500, cashflow:3500, expense:6000, childCost:400, savings:2500,
    liabilities: {
      homeMortgage: { principal: 90000, payment: 1000 },
      schoolLoan:   { principal: 0,     payment: 0 },
      carLoan:      { principal: 15000, payment: 300 },
      creditCard:   { principal: 22000, payment: 700 },
    },
  },
  {
    name:"의사", salary:13200, cashflow:4900, expense:8300, childCost:700, savings:3500,
    liabilities: {
      homeMortgage: { principal: 202000, payment: 1900 },
      schoolLoan:   { principal: 150000, payment: 700 },
      carLoan:      { principal: 19000,  payment: 300 },
      creditCard:   { principal: 10000,  payment: 200 },
    },
  },
  {
    name:"운동선수", salary:23000, cashflow:7200, expense:15800, childCost:1500, savings:4000,
    liabilities: {
      homeMortgage: { principal: 300000, payment: 2700 },
      schoolLoan:   { principal: 0,      payment: 0 },
      carLoan:      { principal: 80000,  payment: 1100 },
      creditCard:   { principal: 12000,  payment: 300 },
    },
  },
];

// ─── 직업 조회 ───
export function findJob(name) {
  if (!name) return null;
  const exact = JOBS.find((j) => j.name === name);
  if (exact) return exact;
  const trimmed = String(name).trim();
  return JOBS.find((j) => trimmed.startsWith(j.name) || j.name.startsWith(trimmed)) || null;
}

export function estimateSalary(name) {
  return findJob(name)?.salary || 0;
}

/**
 * 총지출 추정 — 저장된 게임에 totalExpense가 없을 때 사용.
 * 총지출 = 직업 지출 + 자녀 양육비 + 대출 이자(월 10%)
 */
export function estimateTotalExpense({ jobName, babies = 0, bankLoan = 0, loanInterest = null } = {}) {
  const job = findJob(jobName);
  const interest = loanInterest != null ? loanInterest : Math.round((bankLoan || 0) * 0.1);
  const base = job?.expense || 0;
  const childCost = job?.childCost || 0;
  return base + (babies || 0) * childCost + interest;
}
