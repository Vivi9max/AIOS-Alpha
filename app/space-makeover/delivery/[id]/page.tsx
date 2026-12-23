import SpaceMakeoverCustomerDelivery from "@/components/space-makeover/SpaceMakeoverCustomerDelivery";
import {
  getPublicSpaceMakeoverDelivery,
  recordSpaceMakeoverDeliveryEvent,
} from "@/lib/commercial/space-makeover-delivery-access";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}

export default async function CustomerDeliveryPage({
  params,
  searchParams,
}: Props) {
  const { id } = await params;
  const { token } = await searchParams;

  if (!token) {
    return <Unavailable />;
  }

  try {
    const result = await getPublicSpaceMakeoverDelivery(id, token);

    // Record a valid customer page visit.
    // Tracking failures must not prevent an authorized customer
    // from viewing an otherwise valid delivery.
    try {
      await recordSpaceMakeoverDeliveryEvent(
        id,
        token,
        "access",
      );
    } catch (error) {
      console.error(
        "[SpaceMakeover] Failed to record customer access event",
        error,
      );
    }

    return (
      <SpaceMakeoverCustomerDelivery
        orderId={id}
        token={token}
        version={result.version}
      />
    );
  } catch {
    return <Unavailable />;
  }
}

function Unavailable() {
  return (
    <main
      style={{
        maxWidth: 600,
        margin: "80px auto",
        padding: 24,
        textAlign: "center",
      }}
    >
      <h1>交付链接不可用</h1>
      <p style={{ color: "#64748b", lineHeight: 1.8 }}>
        此链接可能已过期、被撤销或输入不完整。
        请联系服务提供方重新获取有效的交付链接。
      </p>
    </main>
  );
}
