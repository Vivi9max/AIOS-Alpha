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
  const [{ id }, query] = await Promise.all([params, searchParams]);

  return (
    <main
      style={{
        minHeight: "100vh",
        boxSizing: "border-box",
        background: "#f8fafc",
        padding: "24px 14px 40px",
      }}
    >
      <div style={{ width: "100%", maxWidth: 680, margin: "0 auto" }}>
        <SpaceMakeoverCustomerQuote
          orderId={id}
          token={query.token ?? ""}
        />
      </div>
    </main>
  );
}
