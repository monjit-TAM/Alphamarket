import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HelmetProvider } from "react-helmet-async";
import { AuthProvider } from "@/lib/auth";
import NotFound from "@/pages/not-found";
import Home from "@/pages/home";
import { LoginPage, RegisterPage } from "@/pages/auth";
import StrategiesMarketplace from "@/pages/strategies-marketplace";
import StrategyDetail from "@/pages/strategy-detail";
import AdvisorsListing from "@/pages/advisors-listing";
import AdvisorDetail from "@/pages/advisor-detail";
import Dashboard from "@/pages/dashboard/index";
import AdminDashboard from "@/pages/admin/index";
import MarketOutlook from "@/pages/market-outlook";
import LearnPage from "@/pages/learn";
import InsightsPage from "@/pages/insights";
import ContentDetail from "@/pages/content-detail";
import ForgotPasswordPage from "@/pages/forgot-password";
import ResetPasswordPage from "@/pages/reset-password";
import SubscribePage from "@/pages/subscribe";
import PaymentPage from "@/pages/payment";
import AgreementPage from "@/pages/agreements";
import PaymentCallbackPage from "@/pages/payment-callback";
import InvestorDashboard from "@/pages/investor-dashboard";
import RiskProfilingPage from "@/pages/risk-profiling";
import EkycPage from "@/pages/ekyc";
import PmlaVerifyPage from "@/pages/pmla-verify";
import MicrositeEditor from "@/pages/dashboard/microsite-editor";
import AdvisorMicrosite from "@/pages/advisor-microsite";
import PortfolioPage from "@/pages/portfolio";
import GoalsPage from "@/pages/goals";
import EsignAgreementPage from "@/pages/esign-agreement";
import StrategyPerformance from "@/pages/strategy-performance";
import DyorPage from "@/pages/dyor/index";
import ToolPricingPage from "@/pages/tool-pricing";
import { TermsAndConditions, CancellationPolicy, PrivacyPolicy, LegalAgreement, ShippingAndReturns, ContactUs } from "@/pages/legal";
import BrokerAdmin from "@/pages/admin/BrokerAdmin";
import Licenses from "@/pages/admin/Licenses";
import ResellerRegister from "@/pages/reseller-register";
import ResellerProgram from "@/pages/reseller-program";
import ResellerAgreement from "@/pages/reseller-agreement";
import ResellerDashboard from "@/pages/reseller-dashboard";
import JoinPage from "@/pages/join";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={LoginPage} />
      <Route path="/register" component={RegisterPage} />
      <Route path="/reseller/dashboard" component={ResellerDashboard} />
      <Route path="/reseller/register" component={ResellerRegister} />
      <Route path="/reseller" component={ResellerProgram} />
      <Route path="/reseller-agreement" component={ResellerAgreement} />
      <Route path="/join/:code" component={JoinPage} />
      <Route path="/join" component={JoinPage} />
      <Route path="/forgot-password" component={ForgotPasswordPage} />
      <Route path="/reset-password" component={ResetPasswordPage} />
      <Route path="/strategies" component={StrategiesMarketplace} />
      <Route path="/strategies/:id/subscribe" component={SubscribePage} />
      <Route path="/strategies/:id/esign-agreement" component={EsignAgreementPage} />
      <Route path="/strategies/:id/payment" component={PaymentPage} />
      <Route path="/strategies/:id/performance" component={StrategyPerformance} />
      <Route path="/strategies/:id" component={StrategyDetail} />
      <Route path="/advisors" component={AdvisorsListing} />
      <Route path="/advisors/:id" component={AdvisorDetail} />
      <Route path="/insights" component={InsightsPage} />
      <Route path="/market-outlook" component={InsightsPage} />
      <Route path="/learn" component={InsightsPage} />
      <Route path="/content/:id" component={ContentDetail} />
      <Route path="/agreements/:type" component={AgreementPage} />
      <Route path="/payment-callback" component={PaymentCallbackPage} />
      <Route path="/investor-dashboard" component={InvestorDashboard} />
      <Route path="/risk-profiling" component={RiskProfilingPage} />
      <Route path="/ekyc" component={EkycPage} />
      <Route path="/pmla-verify" component={PmlaVerifyPage} />
      <Route path="/advisor/:slug" component={AdvisorMicrosite} />
      <Route path="/portfolio" component={PortfolioPage} />
      <Route path="/goals" component={GoalsPage} />
      <Route path="/terms-and-conditions" component={TermsAndConditions} />
      <Route path="/cancellation-policy" component={CancellationPolicy} />
      <Route path="/privacy-policy" component={PrivacyPolicy} />
      <Route path="/legal-agreement" component={LegalAgreement} />
      <Route path="/shipping-and-delivery" component={ShippingAndReturns} />
      <Route path="/contact-us" component={ContactUs} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/dashboard/subscriber/:id/portfolio" component={Dashboard} />
      <Route path="/dashboard/:rest*" component={Dashboard} />
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/admin/:rest*" component={AdminDashboard} />
          <Route path="/admin/brokers" component={BrokerAdmin} />
          <Route path="/admin/licenses" component={Licenses} />
      <Route path="/pricing" component={ToolPricingPage} />
      <Route path="/dyor" component={DyorPage} />
      <Route path="/dyor/:rest*" component={DyorPage} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HelmetProvider>
        <TooltipProvider>
          <AuthProvider>
            <Toaster />
            <Router />
          </AuthProvider>
        </TooltipProvider>
      </HelmetProvider>
    </QueryClientProvider>
  );
}

export default App;
