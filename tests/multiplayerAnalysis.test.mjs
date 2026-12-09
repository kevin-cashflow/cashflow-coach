import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeRoomTimelineForPlayer,
  buildRoomContextPromptBlock,
  normalizeTurnEntryToRoomEvent,
} from "@/lib/multiplayerAnalysis";

test("한 테이블 타임라인에서 타인 마켓 카드 발생 시 내 미매도/매도를 정확히 구분 카운팅한다", () => {
  const room = { id: "r1", code: "CF9A2K", title: "원데이 1테이블" };
  const players = [
    { user_id: "u1", player_name: "정윤후", job: "엔지니어", current_turn: 6, cash: 8000, total_cf: 600, total_assets: 120000, total_debt: 80000, escaped: false },
    { user_id: "u2", player_name: "김철수", job: "의사", current_turn: 6, cash: 15000, total_cf: 1200, total_assets: 200000, total_debt: 100000, escaped: true },
  ];

  const events = [
    {
      id: "e1",
      user_id: "u1",
      player_name: "정윤후",
      turn_number: 1,
      elapsed_sec: 60,
      event_type: "opportunity",
      card_category: "smallDeal",
      card_name: "3BR/2BA 주택",
      action: "bought",
      summary: "3BR/2BA 주택 매수",
    },
    {
      id: "e2",
      user_id: "u2",
      player_name: "김철수",
      turn_number: 2,
      elapsed_sec: 180,
      event_type: "market",
      card_category: "market",
      card_name: "3BR/2BA 주택 매수자 $135,000",
      action: "triggered",
      summary: "마켓: 3BR/2BA 주택 매수자",
    },
    {
      id: "e3",
      user_id: "u2",
      player_name: "김철수",
      turn_number: 3,
      elapsed_sec: 420,
      event_type: "market",
      card_category: "market",
      card_name: "3BR/2BA 주택 매수자 $145,000",
      action: "triggered",
      summary: "마켓: 3BR/2BA 주택 매수자 2차",
    },
    {
      id: "e4",
      user_id: "u1",
      player_name: "정윤후",
      turn_number: 4,
      elapsed_sec: 460,
      event_type: "asset_sell",
      card_category: "market",
      card_name: "3BR/2BA 주택",
      action: "sold",
      summary: "3BR/2BA 주택 매도",
    },
    {
      id: "e5",
      user_id: "u2",
      player_name: "김철수",
      turn_number: 5,
      elapsed_sec: 600,
      event_type: "escape",
      card_category: "escape",
      card_name: "",
      action: "triggered",
      summary: "쥐트랙 탈출",
      payload: { escaped: true },
    },
  ];

  const analysis = analyzeRoomTimelineForPlayer({ room, players, events, myUserId: "u1" });
  assert.equal(analysis.marketStats.totalMarkets, 2);
  assert.equal(analysis.marketStats.otherMarkets, 2);
  assert.equal(analysis.marketStats.heldOnOtherMarketCount, 1);
  assert.equal(analysis.marketStats.soldOnOtherMarketCount, 1);
  assert.equal(analysis.opportunityStats.totalOpportunities, 1);
  assert.equal(analysis.otherHighlights.length, 1);

  const block = buildRoomContextPromptBlock(analysis);
  assert.match(block, /마켓 카드 총 2회/);
  assert.match(block, /김철수 님이 마켓/);
  assert.match(block, /보유 유지\(미매도\) 1회/);
});

test("normalizeTurnEntryToRoomEvent가 PlayMode 턴 로그를 방 이벤트로 정규화한다", () => {
  const ev = normalizeTurnEntryToRoomEvent(
    {
      turn: 3,
      cellType: "MARKET",
      card: { name: "금화 매수자" },
      transaction: "마켓: 금화 매수자 $3,000",
      cashAfter: 5400,
      totalCFAfter: 320,
    },
    { playerName: "이영희", elapsedSec: 125 }
  );
  assert.equal(ev.player_name, "이영희");
  assert.equal(ev.turn_number, 3);
  assert.equal(ev.elapsed_sec, 125);
  assert.equal(ev.event_type, "market");
  assert.equal(ev.card_name, "금화 매수자");
});

test("host_comment 이벤트가 내 코멘트·타인 코멘트와 디브리핑 프롬프트 블록에 반영된다", () => {
  const room = { id: "r1", code: "CF9999", title: "테스트" };
  const players = [
    { user_id: "u1", player_name: "정윤후", job: "엔지니어", current_turn: 3, cash: 2000, total_cf: 300, total_assets: 50000 },
    { user_id: "u2", player_name: "김철수", job: "교사", current_turn: 3, cash: 3000, total_cf: 150, total_assets: 20000 },
  ];
  const events = [
    {
      id: "c1",
      user_id: "u1",
      player_name: "정윤후",
      turn_number: 2,
      elapsed_sec: 140,
      event_type: "host_comment",
      card_name: "3BR/2BA 주택 매수",
      summary: "망설이다가 대출 일으켜서 과감하게 매수함",
      payload: { authorRole: "host", targetSummary: "3BR/2BA 주택 매수" },
    },
    {
      id: "c2",
      user_id: "u2",
      player_name: "김철수",
      turn_number: 3,
      elapsed_sec: 210,
      event_type: "host_comment",
      card_name: "마켓 패스",
      summary: "현금 아끼느라 거래 기회를 보수적으로 넘김",
      payload: { authorRole: "host", targetSummary: "마켓 패스" },
    },
  ];

  const analysis = analyzeRoomTimelineForPlayer({ room, players, events, myUserId: "u1" });
  assert.equal(analysis.myHostComments.length, 1);
  assert.equal(analysis.otherHostComments.length, 1);
  assert.equal(analysis.marketStats.totalMarkets, 0);

  const block = buildRoomContextPromptBlock(analysis);
  assert.match(block, /방장\(진행자\)의 실시간 현장 관찰 코멘트/);
  assert.match(block, /망설이다가 대출 일으켜서 과감하게 매수함/);
  assert.match(block, /현금 아끼느라 거래 기회를 보수적으로 넘김/);
});
