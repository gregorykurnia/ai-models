"use client";
import { usePathname } from "next/navigation";
import { DidNotLoad } from "@/atlas/did-not-load";
import { sectionOf } from "@/lib/site-nav";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return <DidNotLoad section={sectionOf(usePathname())} retry={retry} />;
}
