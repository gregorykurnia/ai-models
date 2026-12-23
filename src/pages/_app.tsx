import type { AppProps } from "next/app";
import "@/app/atlas.css";

/** For 500.tsx only: every other page is in src/app. Global styles can only be imported here. */
export default function App({ Component, pageProps }: AppProps) {
  return <Component {...pageProps} />;
}
