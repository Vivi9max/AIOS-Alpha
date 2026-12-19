"use client";

import { useState } from "react";

import SpaceMakeoverInquiryForm from
  "@/components/space-makeover/SpaceMakeoverInquiryForm";

const cases = [
  {
    title: "8㎡出租屋卧室",
    tag: "收纳与睡眠优化",
    budget: "参考预算 ¥1,500–3,500",
    issue: "床体占道、衣物杂乱、照明单一。",
    plan: "核对家具尺寸，利用床底与门后收纳，增加局部照明，优先选择可移动家具。",
    items: "窄型边几、床底收纳箱、可移动衣架、暖色台灯。",
  },
  {
    title: "狭长型小户型客餐厅",
    tag: "动线与复合布局",
    budget: "参考预算 ¥2,500–6,000",
    issue: "沙发、餐桌和通道相互挤占，家具分散，日常物品缺少收纳位置。",
    plan: "先确定入户至厨房和阳台的通道，再选择紧凑型沙发、折叠餐桌和窄深度收纳。",
    items: "双人沙发、折叠餐桌、轻型餐椅、窄深度边柜。",
  },
  {
    title: "单身公寓整体优化",
    tag: "睡眠、工作与收纳分区",
    budget: "参考预算 ¥3,500–8,000",
    issue: "睡眠、工作和休闲功能混杂，桌面与衣物收纳不足。",
    plan: "结合窗户、插座和通道规划工作区，以地毯或开放层架轻量分区，按使用频率安排收纳。",
    items: "书桌与椅子、开放层架、床边照明、窗帘与地毯。",
  },
];

const packages = [
  {
    title: "空间诊断",
    price: "¥29",
    detail: "空间问题梳理、布局优化建议、预算方向。",
  },
  {
    title: "单空间改造",
    price: "¥99",
    detail: "单空间布局方案、概念效果图、家具与软装建议。",
  },
  {
    title: "完整空间方案",
    price: "¥199",
    detail: "空间规划、多视角概念效果图、采购清单、预算拆分与交付报告。",
  },
];

const template = `【AIOS Space Makeover 空间改造咨询】
所在城市：
房屋类型：
改造空间：
空间尺寸/户型：
当前主要问题：
希望达到的效果：
预算范围：
偏好风格：
可提供资料：空间照片 / 户型图 / 尺寸
希望选择：空间诊断 ¥29 / 单空间改造 ¥99 / 完整空间方案 ¥199

请勿发送身份证件、门牌号、银行卡等敏感信息。涉及结构、燃气、电气、防水等事项须由当地具备资质的专业人员现场核查。`;

export default function SpaceMakeoverShowcase() {
  const [copied, setCopied] = useState(false);

  async function copyTemplate() {
    try {
      await navigator.clipboard.writeText(template);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const section = {
    padding: "42px 0",
    borderBottom: "1px solid #e2e8f0",
  };

  const card = {
    background: "#fff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 20,
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f5f7fb",
        color: "#111827",
        padding: "0 18px 56px",
      }}
    >
      <div style={{ maxWidth: 1040, margin: "0 auto" }}>
        <header
          style={{
            height: 64,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e2e8f0",
            fontSize: 12,
            fontWeight: 900,
            letterSpacing: ".12em",
          }}
        >
          <a
            href="/"
            style={{
              color: "inherit",
              textDecoration: "none",
            }}
          >
            AIOS ALPHA
          </a>

          <span>SPACE MAKEOVER</span>
        </header>

        <section style={{ ...section, paddingTop: 68 }}>
          <p
            style={{
              color: "#64748b",
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: ".15em",
            }}
          >
            NATIONWIDE · REMOTE SPACE PLANNING
          </p>

          <h1
            style={{
              fontSize: "clamp(40px,7vw,72px)",
              lineHeight: 1.1,
              letterSpacing: "-.05em",
              margin: "18px 0",
            }}
          >
            让有限空间，
            <br />
            住得更舒服。
          </h1>

          <p
            style={{
              maxWidth: 680,
              color: "#475569",
              fontSize: 16,
              lineHeight: 1.9,
            }}
          >
            面向全国提供旧房局部改造与小空间优化建议。
            从真实户型、生活习惯和预算出发，先解决布局、
            收纳与动线问题，再决定买什么、改什么。
          </p>

          <p
            style={{
              marginTop: 18,
              color: "#9a3412",
              fontSize: 12,
              lineHeight: 1.8,
            }}
          >
            以下案例均为 AI 概念示例，不是真实客户项目、
            施工实景或已完成订单。
          </p>

          <a
            href="#services"
            style={{
              display: "inline-block",
              marginTop: 20,
              padding: "13px 18px",
              background: "#111827",
              color: "#fff",
              borderRadius: 10,
              textDecoration: "none",
              fontWeight: 800,
            }}
          >
            查看服务与价格
          </a>

          <a
            href="#inquiry"
            style={{
              display: "inline-block",
              marginTop: 20,
              marginLeft: 10,
              padding: "13px 18px",
              background: "#fff",
              color: "#111827",
              border: "1px solid #cbd5e1",
              borderRadius: 10,
              textDecoration: "none",
              fontWeight: 800,
            }}
          >
            提交空间需求
          </a>
        </section>

        <section id="cases" style={section}>
          <p
            style={{
              color: "#64748b",
              fontSize: 11,
              letterSpacing: ".15em",
            }}
          >
            CONCEPT CASES
          </p>

          <h2 style={{ fontSize: 34, margin: "10px 0" }}>
            三种常见空间问题
          </h2>

          <p style={{ color: "#64748b", lineHeight: 1.8 }}>
            展示分析方法。实际方案将根据客户提供的真实空间资料重新制作。
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit,minmax(min(100%,290px),1fr))",
              gap: 14,
              marginTop: 20,
            }}
          >
            {cases.map((item, index) => (
              <article key={item.title} style={card}>
                <p
                  style={{
                    color: "#64748b",
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  0{index + 1} / {item.tag}
                </p>

                <h3 style={{ fontSize: 21 }}>
                  {item.title}
                </h3>

                <b style={{ fontSize: 12 }}>
                  {item.budget}
                </b>

                <h4>空间问题</h4>

                <p
                  style={{
                    color: "#64748b",
                    lineHeight: 1.8,
                    fontSize: 13,
                  }}
                >
                  {item.issue}
                </p>

                <h4>优化方向</h4>

                <p
                  style={{
                    color: "#64748b",
                    lineHeight: 1.8,
                    fontSize: 13,
                  }}
                >
                  {item.plan}
                </p>

                <h4>家具与软装参考</h4>

                <p
                  style={{
                    color: "#64748b",
                    lineHeight: 1.8,
                    fontSize: 13,
                  }}
                >
                  {item.items}
                </p>

                <small style={{ color: "#9a3412" }}>
                  AI 概念方案 · 非施工图 · 预算为规划估算
                </small>
              </article>
            ))}
          </div>
        </section>

        <section id="services" style={section}>
          <p
            style={{
              color: "#64748b",
              fontSize: 11,
              letterSpacing: ".15em",
            }}
          >
            SERVICE PACKAGES
          </p>

          <h2 style={{ fontSize: 34, margin: "10px 0" }}>
            先从一个空间开始
          </h2>

          <p style={{ color: "#64748b" }}>
            首批体验服务价格，最终范围和交付时间以订单确认为准。
          </p>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit,minmax(min(100%,220px),1fr))",
              gap: 12,
              marginTop: 20,
            }}
          >
            {packages.map((item) => (
              <article key={item.title} style={card}>
                <h3>{item.title}</h3>

                <strong style={{ fontSize: 34 }}>
                  {item.price}
                </strong>

                <p
                  style={{
                    color: "#64748b",
                    lineHeight: 1.8,
                    fontSize: 13,
                  }}
                >
                  {item.detail}
                </p>

                <a
                  href="#inquiry"
                  style={{
                    display: "inline-block",
                    marginTop: 12,
                    color: "#1d4ed8",
                    fontSize: 13,
                    fontWeight: 800,
                    textDecoration: "none",
                  }}
                >
                  选择此服务 →
                </a>
              </article>
            ))}
          </div>

          <p
            style={{
              color: "#94a3b8",
              fontSize: 11,
              lineHeight: 1.8,
              marginTop: 14,
            }}
          >
            价格为试运营体验报价，不含施工、材料代购、
            上门测量及第三方费用；复杂户型或额外空间需另行确认。
          </p>
        </section>

        <section style={section}>
          <p
            style={{
              color: "#64748b",
              fontSize: 11,
              letterSpacing: ".15em",
            }}
          >
            HOW IT WORKS
          </p>

          <h2 style={{ fontSize: 34 }}>
            从需求到交付
          </h2>

          <ol
            style={{
              lineHeight: 2,
              color: "#475569",
              paddingLeft: 22,
            }}
          >
            <li>
              提交空间照片、尺寸、预算和改造目标。
            </li>
            <li>
              确认套餐、交付内容、时间和修改边界。
            </li>
            <li>
              制作布局、概念表现、家具建议与预算。
            </li>
            <li>
              提交交付报告，完成约定范围内的修改。
            </li>
          </ol>

          <div
            style={{
              ...card,
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 16,
            }}
          >
            <div>
              <h3>准备描述你的空间了吗？</h3>

              <p
                style={{
                  color: "#64748b",
                  fontSize: 13,
                }}
              >
                复制需求模板，粘贴到你常用的咨询渠道。
              </p>
            </div>

            <button
              type="button"
              onClick={copyTemplate}
              style={{
                padding: "12px 16px",
                background: "#111827",
                color: "#fff",
                border: 0,
                borderRadius: 9,
                fontWeight: 800,
              }}
            >
              {copied ? "已复制需求模板" : "复制咨询需求模板"}
            </button>
          </div>
        </section>

        <section
          style={{
            ...card,
            marginTop: 34,
          }}
        >
          <h2 style={{ fontSize: 17 }}>
            服务边界与安全说明
          </h2>

          <p
            style={{
              color: "#64748b",
              fontSize: 12,
              lineHeight: 1.9,
            }}
          >
            本服务提供空间布局、收纳、家具软装建议和概念效果方向，
            不承接施工，不替代建筑、结构、消防及机电专业设计。
            涉及承重墙、结构改动、燃气、电气、防水、消防等事项，
            必须由具备相应资质的专业人员现场核查。
          </p>

          <p
            style={{
              color: "#64748b",
              fontSize: 12,
              lineHeight: 1.9,
            }}
          >
            预算为前期估算，不是供应商实时报价或施工报价。
            未经客户授权，不公开客户照片、户型图、地址或个人信息。
          </p>
        </section>

        {/* Public customer inquiry form */}
        <SpaceMakeoverInquiryForm />

        <footer
          style={{
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginTop: 26,
            paddingTop: 18,
            borderTop: "1px solid #e2e8f0",
            color: "#94a3b8",
            fontSize: 11,
          }}
        >
          <a
            href="/"
            style={{ color: "#475569" }}
          >
            AIOS Alpha
          </a>

          <span>
            Space Makeover · 试运营服务
          </span>
        </footer>
      </div>
    </main>
  );
}
