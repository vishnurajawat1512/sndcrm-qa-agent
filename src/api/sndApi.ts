import type { ApiClient } from './apiClient';
import type { ClientData, JobData, ServiceAreaData, TeamMemberData } from '../support/payloadBuilder';

export type JobStatus = 'SUBMITTED' | 'IN_PROGRESS' | 'PENDING' | 'DONE_PENDING_APPROVAL' | 'ESTIMATE' | 'DONE' | 'CANCELLED';

/** UI label ↔ API enum for job statuses (order = the status dropdown order in the app). */
export const JOB_STATUSES: { label: string; value: JobStatus }[] = [
  { label: 'Submitted', value: 'SUBMITTED' },
  { label: 'In Progress', value: 'IN_PROGRESS' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Done Pending Approval', value: 'DONE_PENDING_APPROVAL' },
  { label: 'Estimate', value: 'ESTIMATE' },
  { label: 'Done', value: 'DONE' },
  { label: 'Cancelled', value: 'CANCELLED' },
];
export const statusValue = (label: string) => JOB_STATUSES.find((s) => s.label.toLowerCase() === label.toLowerCase())?.value ?? (label.toUpperCase().replace(/ /g, '_') as JobStatus);

/**
 * Domain-level API calls (the "caller functions" for the API side). Each method maps to one
 * GraphQL operation; selection sets come from the schema so only arguments live here.
 */
export class SndApi {
  constructor(readonly client: ApiClient) {}

  get franchiseeId() {
    return this.client.franchiseeId;
  }

  // ---------- reference data ----------
  async jobTypes() {
    const r = await this.client.query('listJobTypesByFranchisee', { franchiseeId: this.franchiseeId, limit: 100 }, { depth: 1 });
    return r.jobTypes as { jobTypeId: string; name: string; status: string; days: number; hours: number; minutes: number }[];
  }

  async jobSources() {
    const r = await this.client.query('listJobSourcesByFranchisee', { franchiseeId: this.franchiseeId, limit: 100 }, { depth: 1 });
    return r.jobSources as { jobSourceId: string; name: string }[];
  }

  async accountTimezone(): Promise<string> {
    return (await this.client.query('getAccountTimeZone', { franchiseeId: this.franchiseeId })).timezone;
  }

  // ---------- service areas ----------
  async serviceAreas(search?: string) {
    const r = await this.client.query('getServiceAreasByFranchiseeId', { franchiseeId: this.franchiseeId, search, limit: 50 }, { depth: 2 });
    return r.serviceAreas as any[];
  }

  async serviceAreaByName(name: string) {
    return (await this.serviceAreas(name)).find((s) => s.name === name);
  }

  /**
   * Polygon geometry for one service area. Uses an explicit selection because the generic query's
   * self-heal excludes Coordinate fields when legacy records return null latitude/longitude.
   */
  async serviceAreaGeometry(name: string) {
    const r = await this.client.query<{ serviceAreas: any[] }>(
      'getServiceAreasByFranchiseeId',
      { franchiseeId: this.franchiseeId, search: name, limit: 50 },
      { select: 'serviceAreas { serviceAreaId name geoFenceType polygons { coordinates { lat lng } } }' },
    );
    return r.serviceAreas.find((s) => s.name === name) as
      | { serviceAreaId: string; name: string; geoFenceType: string; polygons: { coordinates: { lat: number; lng: number }[] }[] }
      | undefined;
  }

  async serviceAreasForZip(postalCode: string) {
    const r = await this.client.query('getServiceAreasByPostalCode', { franchiseeId: this.franchiseeId, postalCode }, { depth: 2 });
    return (r.serviceAreas ?? r.data ?? []) as any[];
  }

  async createServiceArea(sa: ServiceAreaData) {
    const r = await this.client.mutate('createServiceArea', { input: sa.toApiInput(this.franchiseeId) }, { depth: 1 });
    return r.serviceArea as { serviceAreaId: string; name: string; timezone: string };
  }

  deleteServiceArea(serviceAreaId: string) {
    return this.client.mutate('deleteServiceArea', { serviceAreaId }, { depth: 1, allowFailure: true });
  }

  // ---------- team ----------
  async users(filter: { search?: string; canBeAssignedToJobs?: boolean; serviceAreaIds?: string[] } = {}) {
    const r = await this.client.query('getFranchiseeUsers', { franchiseeId: this.franchiseeId, limit: 100, ...filter }, { depth: 2 });
    return (r.franchiseeUsers?.users ?? []) as any[];
  }

  async userByEmailOrName(term: string) {
    const t = term.toLowerCase();
    return (await this.users({ search: term })).find((u) => u.email?.toLowerCase() === t || `${u.firstName} ${u.lastName}`.toLowerCase().includes(t));
  }

  async inviteMember(m: TeamMemberData) {
    return this.client.mutate('inviteUser', { input: m.toInviteInput(this.franchiseeId) }, { depth: 1 });
  }

  /** Creates an active subcontractor directly (what the Team page's "Add Subcontractor" does); inviteUser only creates a pending invite. */
  async createSubcontractor(m: TeamMemberData) {
    return this.client.mutate(
      'createSubcontractor',
      {
        input: {
          email: m.email,
          firstName: m.firstName,
          lastName: m.lastName,
          phone: m.phone,
          phoneCode: m.phoneCode,
          franchiseeId: this.franchiseeId,
          roleId: m.roleId,
          callMasking: m.callMasking,
          canBeAssignedToJobs: m.canBeAssignedToJobs,
        },
      },
      { depth: 1 },
    );
  }

  async updateMember(userId: string, input: Record<string, unknown>) {
    return this.client.mutate('updateUser', { userId, input: { franchiseeId: this.franchiseeId, ...input } }, { depth: 1 });
  }

  async addServiceAreaToUser(userId: string, serviceAreaId: string) {
    const f = (await this.client.loadSchema()).field('mutation', 'addServiceAreaToUser');
    const args: Record<string, unknown> = {};
    for (const a of f.args) args[a.name] = /user/i.test(a.name) ? userId : /service/i.test(a.name) ? serviceAreaId : this.franchiseeId;
    return this.client.mutate('addServiceAreaToUser', args, { depth: 1 });
  }

  // ---------- clients ----------
  async clients(search?: string) {
    const r = await this.client.query('listClientsByFranchisee', { franchiseeId: this.franchiseeId, search, limit: 20 }, { depth: 2 });
    return (r.clients ?? []) as any[];
  }

  async clientByPhone(phone: string) {
    const r = await this.client.query('listClientsByFranchisee', { franchiseeId: this.franchiseeId, phone, limit: 5 }, { depth: 2 });
    return (r.clients ?? []).find((c: any) => c.phone?.phoneNumber?.replace(/\D/g, '') === phone.replace(/\D/g, ''));
  }

  async isPhoneUnused(phone: string) {
    return !(await this.clientByPhone(phone));
  }

  async createClient(c: ClientData, serviceLocationId: string, opts: { allowFailure?: boolean } = {}) {
    return this.client.mutate('createClient', { input: c.toApiInput(this.franchiseeId, serviceLocationId) }, { depth: 1, ...opts });
  }

  deleteClient(clientId: string) {
    return this.client.mutate('deleteClient', { clientId }, { depth: 1, allowFailure: true });
  }

  // ---------- jobs ----------
  async createJob(job: JobData, refs: { clientId?: string; jobTypeId: string; jobSourceId: string; techId: string; serviceAreaId?: string }) {
    const r = await this.client.mutate('createJob', { input: job.toApiInput(this.franchiseeId, refs) }, { depth: 1 });
    return r.job as { jobId: string; jobNumber: number; jobStatus: JobStatus; clientId: string };
  }

  async jobByNumber(jobNumber: number) {
    const r = await this.client.query('getJobByJobNumber', { jobNumber }, { depth: 1 });
    return r.job ?? r;
  }

  async jobs(filter: { jobStatus?: JobStatus; search?: string; limit?: number } = {}) {
    const r = await this.client.query('listJobsByFranchisee', { franchiseeId: this.franchiseeId, limit: 20, ...filter }, { depth: 1 });
    return { total: r.total as number, jobs: (r.jobs ?? []) as any[] };
  }

  async setJobStatus(jobId: string, jobStatus: JobStatus) {
    const r = await this.client.mutate('updateJob', { jobId, input: { franchiseeId: this.franchiseeId, jobStatus } }, { depth: 1 });
    return r.job;
  }

  deleteJob(jobId: string) {
    return this.client.mutate('deleteJob', { jobId }, { depth: 1, allowFailure: true });
  }

  async jobStatusSummary() {
    return this.client.query('getJobStatusSummary', { franchiseeId: this.franchiseeId }, { depth: 2 });
  }

  // ---------- timesheets / commissions ----------
  async commissionSettings(userId: string) {
    return this.client.query('getCommissionSettingsByUserAndFranchisee', { userId, franchiseeId: this.franchiseeId }, { depth: 2, allowFailure: true });
  }

  async commissionDefaults() {
    return this.client.query('getFranchiseeCommissionDefaults', { franchiseeId: this.franchiseeId }, { depth: 2 });
  }

  async commissionsReport(filters: Record<string, unknown>) {
    return this.client.query('getCommissionsReport', { filters: { franchiseeId: this.franchiseeId, ...filters } }, { depth: 3 });
  }

  // ---------- masking ----------
  async maskedNumber() {
    const r = await this.client.query('getMaskedNumberByFranchisee', { franchiseeId: this.franchiseeId }, { depth: 2 });
    return r.maskedNumber as { status: string; primaryMaskedNumber?: { phoneNumber: string; phoneCode: string; status: string }; secondaryMaskedNumber?: { phoneNumber: string; status: string } };
  }
}
