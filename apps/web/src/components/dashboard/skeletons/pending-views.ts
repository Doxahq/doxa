import { ContentPagePending } from "~/components/dashboard/content/editor-skeleton"
import { GenerationChangesPending } from "~/components/dashboard/generation-changes/generation-changes-pending"
import {
  BillingAccountSkeleton,
  BillingAccountsSkeleton,
  BillingCreditsSkeleton,
} from "~/components/dashboard/skeletons/billing-skeletons"
import {
  AccountSettingsSkeleton,
  AgentApprovalsSkeleton,
  ConnectedAgentsSkeleton,
  EmailNotificationsSkeleton,
  TeamSkeleton,
  TeamsSkeleton,
} from "~/components/dashboard/skeletons/account-skeletons"
import {
  ProjectGenerationSkeleton,
  ProjectGenerationsSkeleton,
  ProjectOverviewSkeleton,
} from "~/components/dashboard/skeletons/project-skeletons"
import { ApprovalRequestSkeleton, ProjectRequestsSkeleton } from "~/components/dashboard/skeletons/request-skeletons"
import { ProjectImportSkeleton } from "~/components/dashboard/skeletons/import-skeletons"
import { DoxabotInstructionsSkeleton, ProjectDoxabotSkeleton } from "~/components/dashboard/skeletons/doxabot-skeletons"
import { ProjectChatSkeleton } from "~/components/dashboard/skeletons/chat-skeletons"
import { ProjectApprovalsSkeleton, ProjectSettingsSkeleton } from "~/components/dashboard/skeletons/settings-skeletons"
import { SiteSettingsPending, SiteSettingsSectionPending } from "~/components/dashboard/skeletons/site-settings-skeletons"

/**
 * The view each dashboard route shows while its page loads, by name. Route
 * files name a view with `dashboardPendingView`; the dashboard layout
 * registers this map. So these skeletons, and the shell parts they draw (top
 * bar, sidebar state, review panels), load with the dashboard, not with the
 * main bundle that the marketing pages share.
 */
export const DASHBOARD_PENDING_VIEWS = {
  accountSettings: AccountSettingsSkeleton,
  agentApprovals: AgentApprovalsSkeleton,
  approvalRequest: ApprovalRequestSkeleton,
  billingAccount: BillingAccountSkeleton,
  billingAccounts: BillingAccountsSkeleton,
  billingCredits: BillingCreditsSkeleton,
  connectedAgents: ConnectedAgentsSkeleton,
  content: ContentPagePending,
  doxabotInstructions: DoxabotInstructionsSkeleton,
  emailNotifications: EmailNotificationsSkeleton,
  generation: ProjectGenerationSkeleton,
  generationChanges: GenerationChangesPending,
  generations: ProjectGenerationsSkeleton,
  projectApprovals: ProjectApprovalsSkeleton,
  projectChat: ProjectChatSkeleton,
  projectDoxabot: ProjectDoxabotSkeleton,
  projectImport: ProjectImportSkeleton,
  projectOverview: ProjectOverviewSkeleton,
  projectRequests: ProjectRequestsSkeleton,
  projectSettings: ProjectSettingsSkeleton,
  siteSettings: SiteSettingsPending,
  siteSettingsSection: SiteSettingsSectionPending,
  team: TeamSkeleton,
  teams: TeamsSkeleton,
}

export type DashboardPendingViews = typeof DASHBOARD_PENDING_VIEWS
