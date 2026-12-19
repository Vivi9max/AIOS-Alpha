import type { Metadata } from "next";
import SpaceMakeoverShowcase from "@/components/space-makeover/SpaceMakeoverShowcase";

export const metadata: Metadata = {
  title: "AIOS Space Makeover | 旧房局部改造与空间优化",
  description: "面向全国的远程空间诊断、单空间改造与小户型优化服务。",
};

export default function SpaceMakeoverPage() {
  return <SpaceMakeoverShowcase />;
}
