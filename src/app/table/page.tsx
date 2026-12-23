import { TablePage } from "@/atlas/table-page";

export const revalidate = 300;
export const metadata = { title: "Full table" };

export default function Page() {
  return <TablePage view="" />;
}
