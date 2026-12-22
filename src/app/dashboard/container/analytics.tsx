"use client";
import { ArrowLeft, Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

const monthlyData = [
  { month: "Jul", codes: 120 },
  { month: "Aug", codes: 180 },
  { month: "Sep", codes: 90 },
  { month: "Oct", codes: 220 },
  { month: "Nov", codes: 310 },
  { month: "Dec", codes: 150 },
];

const summaryCards = [
  { label: "Total Codes Generated", value: "1,070" },
  { label: "Active Products", value: "3" },
  { label: "Codes This Month", value: "150" },
  { label: "Verified Scans", value: "842" },
];

const Analytics = () => {
  const router = useRouter();

  return (
    <main className="px-6 py-5">
      <header className="flex justify-between items-center">
        <ArrowLeft
          className="text-[#292D32] cursor-pointer"
          onClick={() => router.push("/dashboard")}
        />
        <h1 className="text-[24px] font-[600]">Analytics</h1>
        <Menu className="text-[#292D32]" />
      </header>

      <section className="mt-10 flex flex-col gap-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-3">
          {summaryCards.map((card) => (
            <div
              key={card.label}
              className="flex flex-col gap-1 border-[0.5px] border-[#0000001A] rounded-[4px] p-4 shadow-[2px_2px_4px_rgba(0,0,0,0.06)]"
            >
              <p className="text-[11px] font-[400] text-[#00000066]">
                {card.label}
              </p>
              <p className="text-[22px] font-[600]">{card.value}</p>
            </div>
          ))}
        </div>

        {/* Bar Chart */}
        <div className="flex flex-col gap-3">
          <h2 className="text-[16px] font-[600]">
            Codes Generated (Last 6 Months)
          </h2>
          <div className="w-full h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={monthlyData}
                margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#0000001A" />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="codes" fill="#0A2629" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Product Breakdown */}
        <div className="flex flex-col gap-3">
          <h2 className="text-[16px] font-[600]">By Product</h2>
          {[
            { name: "Johnnie Walker Blue Label", count: 500, pct: 47 },
            { name: "Ciroc Vodka", count: 320, pct: 30 },
            { name: "Malta Guinness", count: 250, pct: 23 },
          ].map((p) => (
            <div key={p.name} className="flex flex-col gap-1">
              <div className="flex justify-between text-[12px] font-[400]">
                <span>{p.name}</span>
                <span className="font-[500]">{p.count}</span>
              </div>
              <div className="w-full h-2 bg-[#0000000D] rounded-full">
                <div
                  className="h-2 bg-[#0A2629] rounded-full"
                  style={{ width: `${p.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
};

export { Analytics };
