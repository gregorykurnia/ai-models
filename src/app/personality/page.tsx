import { PersonalityPage } from "@/atlas/personality-page";

export const revalidate = 300;

export const metadata = { title: "Personality" };

export default function Page() {
  return <PersonalityPage voice="expressiveness" />;
}
