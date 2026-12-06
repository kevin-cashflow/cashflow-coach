import CashflowCoachingSim from "@/components/CashflowCoachingSim";
import AppErrorBoundary from "@/components/AppErrorBoundary";

export default function Home() {
  return (
    <AppErrorBoundary
      compact={false}
      context="Root"
      title="화면을 그리는 중 문제가 생겼어요"
    >
      <CashflowCoachingSim />
    </AppErrorBoundary>
  );
}
