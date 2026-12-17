import { useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useLocation, Link } from "wouter";
import { Navbar } from "@/components/navbar";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Users, BarChart3, LayoutDashboard, LogOut, Settings, IndianRupee, PieChart, Link2, TrendingUp, Package, ShieldCheck, Percent } from "lucide-react";

import AdminAdvisors from "./admin-advisors";
import AdminStrategies from "./admin-strategies";
import AdminSettings from "./admin-settings";
import AdminHome from "./admin-home";
import AdminMonetization from "./admin-monetization";
import AdminAdvisorBreakup from "./admin-advisor-breakup";
import BrokerAdmin from "./BrokerAdmin";
import Licenses from "./Licenses";
import AdminCalls from "./admin-calls";
import AdminBrokerCalls from "./admin-broker-calls";
import AdminBrokerReports from "./admin-broker-reports";
import AdminBaskets from "./admin-baskets";
import AdminToolPricing from "./admin-tool-pricing";
import AdminResellers from "./admin-resellers";
import AdminAccessApprovals, { PendingBadge } from "./access/approvals";
import AdminCommission from "./access/commission";

const sidebarItems = [
  { title: "Dashboard", icon: LayoutDashboard, path: "/admin" },
  { title: "Advisors", icon: Users, path: "/admin/advisors" },
  { title: "Strategies", icon: BarChart3, path: "/admin/strategies" },
  { title: "Advisor Breakup", icon: PieChart, path: "/admin/advisor-breakup" },
  { title: "Monetization", icon: IndianRupee, path: "/admin/monetization" },
  { title: "Settings", icon: Settings, path: "/admin/settings" },
  { title: "Broker Integrations", icon: Link2, path: "/admin/brokers" },
  { title: "Closed Calls", icon: BarChart3, path: "/admin/calls" },
  { title: "Broker Calls", icon: Link2, path: "/admin/broker-calls" },
  { title: "Broker Reports", icon: BarChart3, path: "/admin/broker-reports" },
  { title: "Engine Licences", icon: Link2, path: "/admin/licenses" },
  { title: "Basket Publishing", icon: Package, path: "/admin/baskets" },
  { title: "Tool Pricing", icon: IndianRupee, path: "/admin/tool-pricing" },
  { title: "Resellers", icon: Users, path: "/admin/resellers" },
  { title: "Access Approvals", icon: ShieldCheck, path: "/admin/access" },
  { title: "Commission", icon: Percent, path: "/admin/commission" },
];

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const [location] = useLocation();

  // the top bar can be one or two rows tall: measure it so the sidebar starts below it
  const shellRef = useRef<HTMLDivElement>(null);
  const [navH, setNavH] = useState(56);
  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const measure = () => setNavH(Math.max(0, Math.round(shell.getBoundingClientRect().top + window.scrollY)));
    measure();
    const ro = new ResizeObserver(measure);
    const nav = shell.parentElement?.previousElementSibling;
    if (nav) ro.observe(nav);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, [user?.role]);

  if (!user || user.role !== "admin") {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex items-center justify-center h-[60vh]">
          <div className="text-center space-y-2">
            <p className="text-muted-foreground">Admin access required.</p>
            <Link href="/login">
              <a className="text-primary font-medium">Sign In</a>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const style = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3rem",
    "--am-nav-h": `${navH}px`,
  };

  const renderPage = () => {
    if (location === "/admin/strategies") return <AdminStrategies />;
    if (location === "/admin/settings") return <AdminSettings />;
    if (location === "/admin/monetization") return <AdminMonetization />;
    if (location === "/admin/advisors") return <AdminAdvisors />;
    if (location === "/admin/advisor-breakup") return <AdminAdvisorBreakup />;
    if (location === "/admin/calls") return <AdminCalls />;
    if (location === "/admin/brokers") return <BrokerAdmin />;
    if (location === "/admin/broker-calls") return <AdminBrokerCalls />;
    if (location === "/admin/baskets") return <AdminBaskets />;
    if (location === "/admin/broker-reports") return <AdminBrokerReports />;
    if (location === "/admin/licenses") return <Licenses />;
    if (location === "/admin/resellers") return <AdminResellers />;
    if (location === "/admin/access") return <AdminAccessApprovals />;
    if (location === "/admin/commission") return <AdminCommission />;
    if (location === "/admin/tool-pricing") return <AdminToolPricing />;
    return <AdminHome />;
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <SidebarProvider style={style as React.CSSProperties}>
        <div ref={shellRef} className="flex w-full" style={{ height: `calc(100vh - ${navH}px)` }}>
          <Sidebar className="md:top-[var(--am-nav-h)] md:h-[calc(100svh-var(--am-nav-h))]">
            <SidebarContent className="pt-2">
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    <SidebarMenuItem>
                      <SidebarMenuButton asChild isActive={false}>
                        <div className="flex items-center gap-2 px-2 py-1">
                          <LayoutDashboard className="w-4 h-4 text-primary" />
                          <span className="font-semibold text-sm">Admin Panel</span>
                        </div>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    {sidebarItems.map((item) => {
                      const isActive = location === item.path || (item.path !== "/admin" && location.startsWith(item.path));
                      return (
                        <SidebarMenuItem key={item.title}>
                          <SidebarMenuButton
                            asChild
                            isActive={isActive}
                            data-testid={`admin-sidebar-${item.title.toLowerCase()}`}
                          >
                            <Link href={item.path}>
                              <item.icon className="w-4 h-4" />
                              <span className="flex-1">{item.title}</span>
                              {item.path === "/admin/access" && <PendingBadge />}
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        onClick={logout}
                        data-testid="admin-sidebar-logout"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Sign Out</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>

          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex items-center h-10 px-3 border-b bg-background flex-shrink-0">
              <SidebarTrigger data-testid="admin-sidebar-toggle" />
              <span className="ml-2 text-sm font-medium text-muted-foreground">Admin Dashboard</span>
            </div>
            <main className="flex-1 overflow-y-auto p-4 md:p-6">
              {renderPage()}
            </main>
          </div>
        </div>
      </SidebarProvider>
    </div>
  );
}
