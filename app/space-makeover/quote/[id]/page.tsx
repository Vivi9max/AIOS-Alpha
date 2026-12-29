import { SpaceMakeoverCustomerQuote } from "@/components/space-makeover/SpaceMakeoverCustomerQuote";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
};

export default async function SpaceMakeoverQuotePage({
  params,
  searchParams,
}: PageProps) {
  const [{ id }, query] = await Promise.all([
    params,
    searchParams,
  ]);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto w-full max-w-2xl">
        <SpaceMakeoverCustomerQuote
          orderId={id}
          token={query.token ?? ""}
        />
      </div>
    </main>
  );
}
