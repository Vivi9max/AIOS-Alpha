"use client";

import { useState } from "react";

interface ShoppingItem {
  id: string;
  name: string;
  specification: string;
  quantity: number;
  unit: string;
  unitPriceFen: number;
  note: string;
}

interface DeliveryVersion {
  id: string;
  versionNumber: number;
  createdAt: number;
  order: {
    customerName: string;
    city: string;
    spaceType: string;
    dimensions: string;
    budget: string;
    quotedAmountFen: number;
  };
  document: {
    problemSummary: string;
    layoutPlan: string;
    designNotes: string;
    shoppingItems: ShoppingItem[];
    budgetNotes: string;
    customerHandover: string;
  };
  images: {
    id: string;
    mimeType: string;
    sizeBytes: number;
  }[];
}

interface Props {
  orderId: string;
  token: string;
  version: DeliveryVersion;
}

function money(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`;
}

function dateTime(value: number): string {
  return new Date(value).toLocaleString("zh-CN", {
    hour12: false,
  });
}

export default function SpaceMakeoverCustomerDelivery({
  orderId,
  token,
  version,
}: Props) {
  const [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false);

  const api =
    `/api/space-makeover/delivery/${encodeURIComponent(orderId)}`;

  async function record(event: "completed") {
    const response = await fetch(api, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      cache: "no-store",
      body: JSON.stringify({
        token,
        event,
      }),
    });

    if (!response.ok) {
      throw new Error("DELIVERY_EVENT_FAILED");
    }

    const result = await response.json();

    if (!result.success) {
      throw new Error("DELIVERY_EVENT_FAILED");
    }
  }

  async function downloadPdf() {
    setWorking(true);
    setNotice("");

    try {
      const url = new URL(
        `${api}/pdf`,
        window.location.origin,
      );

      url.searchParams.set("token", token);

      const response = await fetch(url.toString(), {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (!response.ok) {
        const result = await response.json().catch(() => null);

        throw new Error(
          result?.code || "PDF_DOWNLOAD_FAILED",
        );
      }

      const contentType =
        response.headers.get("Content-Type") || "";

      if (!contentType.includes("application/pdf")) {
        throw new Error("PDF_RESPONSE_INVALID");
      }

      const blob = await response.blob();

      if (blob.size === 0) {
        throw new Error("PDF_FILE_EMPTY");
      }

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");

      anchor.href = objectUrl;
      anchor.download =
        `space-makeover-${orderId}-v${version.versionNumber}.pdf`;

      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 60000);

      setNotice("PDF 已生成，正在下载。");
    } catch (error) {
      console.error(
        "[SpaceMakeover] Customer PDF download failed",
        error,
      );

      const message =
        error instanceof Error ? error.message : "";

      if (message.includes("ACCESS_DENIED")) {
        setNotice("交付链接已失效或无权访问，请联系服务提供方。");
      } else if (message.includes("STORAGE")) {
        setNotice("交付存储服务暂时不可用，请稍后重试。");
      } else {
        setNotice("PDF 生成或下载失败，请稍后重试。");
      }
    } finally {
      setWorking(false);
    }
  }

  async function confirmCompleted() {
    if (
      !window.confirm(
        "确认已经查看并收到本次正式交付成果？",
      )
    ) {
      return;
    }

    setWorking(true);
    setNotice("");

    try {
      await record("completed");
      setNotice("已记录您的交付确认。感谢您的反馈！");
    } catch {
      setNotice("确认记录暂时未能提交，请稍后重试。");
    } finally {
      setWorking(false);
    }
  }

  const imageUrl = (assetId: string) => {
    const url = new URL(
      `${api}/images/${encodeURIComponent(assetId)}`,
      window.location.origin,
    );

    url.searchParams.set("token", token);
    url.searchParams.set("versionId", version.id);

    return url.toString();
  };

  return (
    <main
      style={{
        maxWidth: 900,
        margin: "0 auto",
        padding: "24px 16px 60px",
        color: "#1f2937",
      }}
    >
      <header style={{ marginBottom: 24 }}>
        <p style={{ fontSize: 12, color: "#64748b" }}>
          AIOS SPACE MAKEOVER / CUSTOMER DELIVERY
        </p>

        <h1 style={{ fontSize: 25 }}>
          空间改造正式交付报告
        </h1>

        <p style={{ color: "#64748b", fontSize: 13 }}>
          正式版本 V{version.versionNumber}
          {" · "}
          {dateTime(version.createdAt)}
        </p>
      </header>

      <section style={sectionStyle}>
        <h2>订单信息</h2>
        <p>客户：{version.order.customerName}</p>
        <p>城市：{version.order.city}</p>
        <p>改造空间：{version.order.spaceType}</p>
        <p>空间尺寸：{version.order.dimensions || "未提供"}</p>
        <p>客户预算：{version.order.budget || "未提供"}</p>
        <p>服务报价：{money(version.order.quotedAmountFen)}</p>
      </section>

      <section style={sectionStyle}>
        <h2>一、空间问题诊断</h2>
        <p>{version.document.problemSummary || "未填写"}</p>
      </section>

      <section style={sectionStyle}>
        <h2>二、空间布局方案</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>
          {version.document.layoutPlan || "未填写"}
        </p>
      </section>

      <section style={sectionStyle}>
        <h2>三、设计说明</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>
          {version.document.designNotes || "未填写"}
        </p>
      </section>

      <section style={sectionStyle}>
        <h2>四、正式效果图与图片资产</h2>

        {version.images.length === 0 ? (
          <p>本版本未包含图片资产。</p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 12,
            }}
          >
            {version.images.map((image, index) => (
              <figure key={image.id} style={{ margin: 0 }}>
                <img
                  src={imageUrl(image.id)}
                  alt={`正式交付图片 ${index + 1}`}
                  style={{
                    width: "100%",
                    height: "auto",
                    borderRadius: 8,
                  }}
                />

                <figcaption
                  style={{
                    fontSize: 12,
                    color: "#64748b",
                  }}
                >
                  图片 {index + 1}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </section>

      <section style={sectionStyle}>
        <h2>五、家具采购清单</h2>

        {version.document.shoppingItems.length === 0 ? (
          <p>本版本没有采购清单项目。</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 13,
              }}
            >
              <thead>
                <tr>
                  <th style={cellStyle}>项目</th>
                  <th style={cellStyle}>规格</th>
                  <th style={cellStyle}>数量</th>
                  <th style={cellStyle}>单价</th>
                  <th style={cellStyle}>备注</th>
                </tr>
              </thead>

              <tbody>
                {version.document.shoppingItems.map((item) => (
                  <tr key={item.id}>
                    <td style={cellStyle}>{item.name}</td>
                    <td style={cellStyle}>{item.specification}</td>
                    <td style={cellStyle}>
                      {item.quantity} {item.unit}
                    </td>
                    <td style={cellStyle}>
                      {money(item.unitPriceFen)}
                    </td>
                    <td style={cellStyle}>{item.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section style={sectionStyle}>
        <h2>六、预算说明</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>
          {version.document.budgetNotes || "未填写"}
        </p>
      </section>

      <section style={sectionStyle}>
        <h2>七、客户交付说明</h2>
        <p style={{ whiteSpace: "pre-wrap" }}>
          {version.document.customerHandover || "未填写"}
        </p>
      </section>

      <section style={sectionStyle}>
        <h2>安全与服务边界</h2>
        <p>
          本报告为非施工图性质的空间优化建议，不构成建筑结构安全鉴定或专业施工设计。
          涉及承重结构、燃气、电气、防水等事项，须由具备相应资质的专业人员现场核查。
        </p>
      </section>

      <section
        className="delivery-actions"
        style={{
          ...sectionStyle,
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          disabled={working}
          onClick={() => void downloadPdf()}
          style={buttonStyle}
        >
          {working ? "处理中..." : "下载正式 PDF 报告"}
        </button>

        <button
          type="button"
          disabled={working}
          onClick={() => void confirmCompleted()}
          style={buttonStyle}
        >
          确认收到交付
        </button>
      </section>

      {notice ? (
        <p role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}

      <style jsx global>{`
        @media print {
          body {
            background: #fff !important;
          }

          .delivery-actions {
            display: none !important;
          }

          main {
            max-width: none !important;
            padding: 0 !important;
          }

          section {
            break-inside: avoid;
          }
        }
      `}</style>
    </main>
  );
}

const sectionStyle = {
  border: "1px solid #e5e7eb",
  borderRadius: 10,
  padding: 16,
  marginBottom: 14,
  background: "#fff",
};

const cellStyle = {
  border: "1px solid #e5e7eb",
  padding: 8,
  textAlign: "left" as const,
};

const buttonStyle = {
  border: "1px solid #d1d5db",
  borderRadius: 8,
  padding: "10px 14px",
  fontWeight: 600,
  background: "#111827",
  color: "#fff",
};
