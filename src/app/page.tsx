import { RankingPage } from "@/atlas/ranking-page";

export const revalidate = 300;

export default function Home() {
  return <RankingPage slug="intelligence-index" />;
}
