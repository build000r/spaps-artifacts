export type ArtifactVisibility = 'private' | 'team' | 'public';

export type AccessReason =
  | 'public'
  | 'owner'
  | 'team_entitlement'
  | 'explicit_invite';

export type TeamReason = 'spaps_entitlement' | 'email_domain' | 'none';

export type CreatorPlanTier = 'self_hosted' | 'free_demo' | 'creator_pass' | 'team';

export interface VerifiedUser {
  id: string;
  email: string;
  displayName: string;
  role?: string;
}

export interface CreatorQuotaSummary {
  plan: CreatorPlanTier;
  billingEnabled: boolean;
  hasCreatorPass: boolean;
  creatorEntitlementKey: string;
  priceDisplay: string;
  artifactsUsed: number;
  maxArtifacts: number;
  maxGrantsPerArtifact: number;
  compilesToday: number;
  maxCompilesPerDay: number;
}

export interface MeResponse {
  user: VerifiedUser;
  isTeamMember: boolean;
  teamReason: TeamReason;
  entitlementKey: string;
  quota: CreatorQuotaSummary;
}

export interface PublicClientConfig {
  apiUrl: string;
  publishableKey: string;
  hostedBannerEnabled: boolean;
  githubRepoUrl: string;
  creatorBillingEnabled: boolean;
  creatorPriceDisplay: string;
}

export interface CheckoutSessionResult {
  url: string;
  sessionId: string;
}

export interface ArtifactGrant {
  id: string;
  artifactId: string;
  granteeEmail: string;
  granteeUserId: string | null;
  status: 'active' | 'pending';
  createdAt: string;
}

export interface ArtifactSummary {
  id: string;
  slug: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerName: string;
  title: string;
  visibility: ArtifactVisibility;
  grantCount: number;
  createdAt: string;
  updatedAt: string;
  accessReason?: AccessReason;
}

export interface TeamAuthorGroup {
  authorUserId: string;
  authorEmail: string;
  authorName: string;
  artifacts: ArtifactSummary[];
}

export interface ArtifactListResponse {
  mine: ArtifactSummary[];
  teamByAuthor: TeamAuthorGroup[];
  sharedWithMe: ArtifactSummary[];
}

export interface ArtifactRecord extends ArtifactSummary {
  sourceTsx: string;
  compiledJs: string;
  compiledCss: string;
}

export interface VerifiedViewerSummary {
  id: string;
  email: string;
  displayName: string;
  isTeamMember: boolean;
  teamReason: TeamReason;
}

export interface ArtifactDetailResponse {
  artifact: ArtifactRecord;
  accessReason: AccessReason;
  isOwner: boolean;
  verifiedViewer: VerifiedViewerSummary | null;
  grants?: ArtifactGrant[];
}

export interface CompileDiagnostic {
  line: number;
  column: number;
  message: string;
  category: 'syntax' | 'semantic' | 'import' | 'bundle';
}

export type CompileResponse =
  | {
      ok: true;
      compiledJs: string;
      compiledCss: string;
    }
  | {
      ok: false;
      diagnostics: CompileDiagnostic[];
    };

export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  defaultTitle: string;
  defaultVisibility: ArtifactVisibility;
  sourceTsx: string;
}

export interface ShowcaseSeedDefinition {
  id: string;
  slug: string;
  ownerUserId: string;
  ownerEmail: string;
  ownerName: string;
  title: string;
  visibility: ArtifactVisibility;
  sourceTsx: string;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  spaps?: {
    apiUrl: string;
    reachable: boolean;
  };
}

export interface AgentTokenSummary {
  id: string;
  label: string;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AgentTokenCreatedResponse {
  token: string;
  record: AgentTokenSummary;
}

export interface DeviceAuthStartResponse {
  deviceCode: string;
  userCode: string;
  verifyUrl: string;
  expiresIn: number;
  intervalSeconds: number;
}

export type DeviceAuthPollResponse =
  | { status: 'pending' }
  | { status: 'expired' }
  | { status: 'approved'; token: string; email: string; label: string };

export interface PublishArtifactResponse extends ArtifactDetailResponse {
  action: 'created' | 'updated';
  url: string;
}
