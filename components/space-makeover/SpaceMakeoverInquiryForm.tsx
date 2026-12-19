"use client";

import { useState } from "react";
import type { FormEvent } from "react";

const initialForm = {
  customerName: "",
  contact: "",
  city: "",
  propertyType: "住宅",
  spaceType: "",
  dimensions: "",
  budget: "",
  style: "",
  goals: "",
  customerNotes: "",
  packageType: "diagnostic",
  sourceChannel: "other",
  website: "",
};

const fieldStyle = {
  width: "100%",
  boxSizing: "border-box" as const,
  padding: "12px",
  border: "1px solid #cbd5e1",
  borderRadius: 9,
  background: "#fff",
  color: "#111827",
  fontSize: 14,
};

export default function SpaceMakeoverInquiryForm() {
  const [form, setForm] = useState(initialForm);
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  function update(
    key: keyof typeof initialForm,
    value: string,
  ) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) return;

    setSubmitting(true);
    setMessage("");
    setSuccess(false);

    try {
      const response = await fetch(
        "/api/space-makeover/inquiries",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...form,
            consent,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          typeof result.message === "string"
            ? result.message
            : "提交失败，请稍后重试。",
        );
      }

      setSuccess(true);
      setMessage(
        "需求已提交成功。请保留你的联系方式，等待进一步确认。"
      );
      setForm(initialForm);
      setConsent(false);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "网络异常，请稍后重试。",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      id="inquiry"
      style={{
        marginTop: 40,
        padding: 22,
        border: "1px solid #e2e8f0",
        borderRadius: 16,
        background: "#fff",
      }}
    >
      <p style={{
        color: "#64748b",
        fontSize: 11,
        letterSpacing: ".15em",
        fontWeight: 800,
      }}>
        START YOUR PROJECT
      </p>

      <h2 style={{ fontSize: 30, margin: "10px 0" }}>
        提交你的空间需求
      </h2>

      <p style={{
        color: "#64748b",
        fontSize: 13,
        lineHeight: 1.8,
      }}>
        填写基本情况，我们会先确认需求和服务范围。
        提交不代表已经付款或正式签订服务订单。
      </p>

      <form onSubmit={submit}>
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,240px),1fr))",
          gap: 14,
          marginTop: 20,
        }}>
          <label>
            <span>称呼 *</span>
            <input
              required
              maxLength={80}
              value={form.customerName}
              onChange={(e) => update("customerName", e.target.value)}
              placeholder="怎么称呼你"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>联系方式 *</span>
            <input
              required
              maxLength={160}
              value={form.contact}
              onChange={(e) => update("contact", e.target.value)}
              placeholder="微信号或手机号"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>所在城市 *</span>
            <input
              required
              maxLength={80}
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              placeholder="例如：深圳、杭州、成都"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>房屋类型 *</span>
            <select
              value={form.propertyType}
              onChange={(e) => update("propertyType", e.target.value)}
              style={fieldStyle}
            >
              <option value="住宅">住宅</option>
              <option value="出租房">出租房</option>
              <option value="二手房">二手房</option>
              <option value="公寓">公寓</option>
              <option value="其他">其他</option>
            </select>
          </label>

          <label>
            <span>改造空间 *</span>
            <input
              required
              maxLength={120}
              value={form.spaceType}
              onChange={(e) => update("spaceType", e.target.value)}
              placeholder="例如：卧室、客厅、厨房"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>空间尺寸</span>
            <input
              maxLength={200}
              value={form.dimensions}
              onChange={(e) => update("dimensions", e.target.value)}
              placeholder="例如：约8㎡，尺寸可后续补充"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>预算范围</span>
            <input
              maxLength={120}
              value={form.budget}
              onChange={(e) => update("budget", e.target.value)}
              placeholder="例如：2000-5000元"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>偏好风格</span>
            <input
              maxLength={120}
              value={form.style}
              onChange={(e) => update("style", e.target.value)}
              placeholder="例如：简约、原木、日式"
              style={fieldStyle}
            />
          </label>

          <label>
            <span>服务套餐 *</span>
            <select
              value={form.packageType}
              onChange={(e) => update("packageType", e.target.value)}
              style={fieldStyle}
            >
              <option value="diagnostic">空间诊断 · ¥29</option>
              <option value="single-space">单空间改造 · ¥99</option>
              <option value="full-plan">完整空间方案 · ¥199</option>
            </select>
          </label>

          <label>
            <span>从哪里了解到我们</span>
            <select
              value={form.sourceChannel}
              onChange={(e) => update("sourceChannel", e.target.value)}
              style={fieldStyle}
            >
              <option value="other">其他 / 自然搜索</option>
              <option value="xiaohongshu">小红书</option>
              <option value="xianyu">闲鱼</option>
              <option value="douyin">抖音</option>
              <option value="wechat-channels">微信视频号</option>
              <option value="youtube">YouTube</option>
              <option value="referral">朋友推荐</option>
            </select>
          </label>
        </div>

        <label style={{ display: "block", marginTop: 16 }}>
          <span>希望解决的问题 *</span>
          <textarea
            required
            maxLength={1200}
            rows={4}
            value={form.goals}
            onChange={(e) => update("goals", e.target.value)}
            placeholder="描述目前空间的问题，以及希望改造成什么样子。"
            style={{ ...fieldStyle, resize: "vertical" }}
          />
        </label>

        <label style={{ display: "block", marginTop: 16 }}>
          <span>其他补充</span>
          <textarea
            maxLength={800}
            rows={3}
            value={form.customerNotes}
            onChange={(e) => update("customerNotes", e.target.value)}
            placeholder="其他希望我们了解的信息（选填）"
            style={{ ...fieldStyle, resize: "vertical" }}
          />
        </label>

        <input
          aria-hidden="true"
          tabIndex={-1}
          autoComplete="off"
          value={form.website}
          onChange={(e) => update("website", e.target.value)}
          style={{
            position: "absolute",
            left: "-10000px",
            width: 1,
            height: 1,
          }}
        />

        <label style={{
          display: "flex",
          gap: 10,
          alignItems: "flex-start",
          marginTop: 18,
          fontSize: 12,
          lineHeight: 1.8,
          color: "#475569",
        }}>
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            required
            style={{ marginTop: 4 }}
          />
          <span>
            我同意提交以上资料用于本次空间改造需求沟通。
            不要填写身份证号、银行卡号或详细门牌地址。
            未经授权，客户照片和户型资料不会公开展示。
          </span>
        </label>

        <button
          type="submit"
          disabled={submitting || !consent}
          style={{
            width: "100%",
            marginTop: 20,
            padding: 15,
            border: 0,
            borderRadius: 10,
            background: submitting ? "#64748b" : "#111827",
            color: "#fff",
            fontWeight: 800,
            fontSize: 15,
            cursor: submitting ? "wait" : "pointer",
          }}
        >
          {submitting ? "正在提交..." : "提交空间改造需求"}
        </button>

        {message && (
          <p
            role="status"
            style={{
              marginTop: 14,
              color: success ? "#166534" : "#b91c1c",
              fontSize: 13,
              lineHeight: 1.7,
            }}
          >
            {message}
          </p>
        )}
      </form>
    </section>
  );
}
