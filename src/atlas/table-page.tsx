import { notFound } from "next/navigation";
import { getMasterDataset } from "@/lib/data";
import { getPersonalityDataset } from "@/lib/personality";
import { tableData } from "@/lib/table-data";
import Table from "./table";

export async function TablePage({ view }: { view: string }) {
  const data = tableData(view, await getMasterDataset(), getPersonalityDataset()) ?? notFound();
  return <Table key={view} data={data} />;
}
