"use client";

import { use } from "react";
import { Workbench } from "@/components/workbench/workbench";

export default function ProjectWorkbenchPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <Workbench projectId={id} />;
}
