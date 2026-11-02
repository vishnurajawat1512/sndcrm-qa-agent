import { faker } from '@faker-js/faker';
import { ENV } from '../../config/env';
import { addHours, futureSlot, randomUsPhone, uniqueName } from './utils';

/**
 * Common payload builder: one domain object per entity, usable for both the UI (form values)
 * and the API (GraphQL input). Defaults produce a valid Los Angeles record; override per test.
 *
 *   const client = PayloadBuilder.client().with({ phone }).build();
 *   await clientPage.create(client);                          // UI
 *   await sndApi.createClient(client, serviceAreaId);          // API
 */

export interface Address {
  addressLine: string;
  /** Text typed into the address autocomplete. */
  search: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  lat: number;
  lng: number;
}

export const LA_ADDRESS: Address = {
  addressLine: '200 N Spring St',
  search: '200 N Spring St, Los Angeles, CA 90012',
  city: 'Los Angeles',
  region: 'California',
  postalCode: '90012',
  country: 'United States',
  lat: 34.0537,
  lng: -118.2428,
};

export interface ZipCode {
  postalCode: string;
  city: string;
  state: string;
  bounds: { northeast: { lat: number; lng: number }; southwest: { lat: number; lng: number } };
}

export const LA_ZIPS: ZipCode[] = [
  { postalCode: '90012', city: 'Los Angeles', state: 'CA', bounds: { northeast: { lat: 34.0846, lng: -118.2183 }, southwest: { lat: 34.0386, lng: -118.2587 } } },
  { postalCode: '90013', city: 'Los Angeles', state: 'CA', bounds: { northeast: { lat: 34.0533, lng: -118.2318 }, southwest: { lat: 34.0367, lng: -118.2552 } } },
  { postalCode: '90014', city: 'Los Angeles', state: 'CA', bounds: { northeast: { lat: 34.0484, lng: -118.2465 }, southwest: { lat: 34.0386, lng: -118.2618 } } },
];

abstract class Builder<T> {
  protected abstract defaults(): T;
  protected overrides: Partial<T> = {};
  with(o: Partial<T>) {
    this.overrides = { ...this.overrides, ...o };
    return this;
  }
}

// ---------------- service area ----------------
/** UI colour swatch name → hex the API requires. */
export const COLOR_HEX: Record<string, string> = {
  Red: '#ef4444', Blue: '#3b82f6', Green: '#22c55e', Yellow: '#eab308', Orange: '#f97316', Pink: '#ec4899', Purple: '#a855f7',
  Teal: '#14b8a6', Indigo: '#6366f1', Cyan: '#06b6d4', Lime: '#84cc16', Amber: '#f59e0b', Rose: '#f43f5e', Violet: '#8b5cf6',
};

export class ServiceAreaData {
  constructor(
    public name: string,
    public zipcodes: ZipCode[],
    public timezone: string,
    public timezoneLabel: string,
    public color: string,
    /** Zip codes added then removed in the UI flow. */
    public zipsToRemove: string[],
  ) {}

  get polygon() {
    const b = this.zipcodes.map((z) => z.bounds);
    const north = Math.max(...b.map((x) => x.northeast.lat));
    const south = Math.min(...b.map((x) => x.southwest.lat));
    const east = Math.max(...b.map((x) => x.northeast.lng));
    const west = Math.min(...b.map((x) => x.southwest.lng));
    return { bounds: { north, south, east, west }, coords: [{ lat: north, lng: west }, { lat: north, lng: east }, { lat: south, lng: east }, { lat: south, lng: west }] };
  }

  toApiInput(franchiseeId: string) {
    const p = this.polygon;
    return {
      name: this.name,
      franchiseeId,
      geoFenceType: 'polygon',
      geofencePolygons: { bounds: p.bounds, allPolygons: [{ coordinates: p.coords }] },
      zipcodes: this.zipcodes.map((z) => ({ postal_code: z.postalCode, locality: z.city, administrative_area_level_1: z.state, country: 'US', bounds: z.bounds })),
      timezone: this.timezone,
      isActive: true,
      color: COLOR_HEX[this.color] ?? this.color,
      serviceLocation: `${this.zipcodes[0].postalCode}, ${this.zipcodes[0].city}, California, United States`,
    };
  }
}

export class ServiceAreaBuilder extends Builder<ServiceAreaData> {
  protected defaults() {
    return new ServiceAreaData(uniqueName('Area'), [LA_ZIPS[0], LA_ZIPS[1]], ENV.defaultTimezone, ENV.defaultTimezoneLabel, 'Blue', [LA_ZIPS[2].postalCode]);
  }
  build(): ServiceAreaData {
    return Object.assign(this.defaults(), this.overrides);
  }
}

// ---------------- team member ----------------
export type MemberType = 'User' | 'Subcontractor';

export class TeamMemberData {
  constructor(
    public type: MemberType,
    public firstName: string,
    public lastName: string,
    public email: string,
    public phoneCode: string,
    public phone: string,
    public roleId: string,
    public permissionLevel: string,
    public jobTypes: string[],
    public dailyCapacity: number,
    public canBeAssignedToJobs: boolean,
    public callMasking: boolean,
  ) {}

  get fullName() {
    return `${this.firstName} ${this.lastName}`;
  }

  toInviteInput(franchiseeId: string) {
    return {
      email: this.email,
      franchiseeId,
      roleId: this.roleId,
      metadata: { name: this.fullName, phoneCode: this.phoneCode, phone: this.phone, callMasking: this.callMasking, canBeAssignedToJobs: this.canBeAssignedToJobs },
    };
  }
}

export class TeamMemberBuilder extends Builder<TeamMemberData> {
  protected defaults() {
    const first = faker.person.firstName();
    const tag = faker.string.alphanumeric(6).toLowerCase();
    return new TeamMemberData('User', first, `QaTech${tag}`, `qa.auto.${tag}@${ENV.inviteEmailDomain}`, '+1', randomUsPhone(), 'tech', 'Technician', [], 3, true, true);
  }
  technician() {
    return this.with({ type: 'User', roleId: 'tech', permissionLevel: 'Technician' });
  }
  subcontractor() {
    return this.with({ type: 'Subcontractor', roleId: 'tech', permissionLevel: 'Technician' });
  }
  build(): TeamMemberData {
    return Object.assign(this.defaults(), this.overrides);
  }
}

// ---------------- client ----------------
export class ClientData {
  constructor(
    public firstName: string,
    public lastName: string,
    public companyName: string,
    public email: string,
    public phoneCode: string,
    public phone: string,
    public address: Address,
    public adSource?: string,
  ) {}

  get fullName() {
    return `${this.firstName} ${this.lastName}`.trim();
  }

  toApiInput(franchiseeId: string, serviceLocationId: string) {
    const a = this.address;
    return {
      franchiseeId,
      firstName: this.firstName,
      lastName: this.lastName,
      email: this.email,
      companyName: this.companyName,
      phone: { phoneNumber: this.phone, phoneCode: this.phoneCode },
      adSource: this.adSource,
      allowBilling: true,
      taxExempt: false,
      serviceLocationId,
      addresses: [{ addressLine: a.addressLine, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country, map: { latitude: a.lat, longitude: a.lng }, isPrimary: true, type: 'Home' }],
    };
  }

  toJobClientInput() {
    return { firstName: this.firstName, lastName: this.lastName, email: this.email, companyName: this.companyName, phone: { phoneNumber: this.phone, phoneCode: this.phoneCode }, allowBilling: true, taxExempt: false };
  }
}

export class ClientBuilder extends Builder<ClientData> {
  protected defaults() {
    const first = faker.person.firstName();
    return new ClientData(first, `QaClient${faker.string.alpha(4)}`, `${uniqueName('Co')}`, `qa.client.${faker.string.alphanumeric(6).toLowerCase()}@example.com`, '+1', randomUsPhone(), LA_ADDRESS);
  }
  build(): ClientData {
    return Object.assign(this.defaults(), this.overrides);
  }
}

// ---------------- job ----------------
export class JobData {
  constructor(
    public client: ClientData,
    public jobType: string,
    public jobSource: string,
    public description: string,
    public start: Date,
    public end: Date,
    public timezone: string,
    public technician: string,
    public serviceArea?: string,
  ) {}

  toApiInput(franchiseeId: string, refs: { clientId?: string; jobTypeId: string; jobSourceId: string; techId: string; serviceAreaId?: string }) {
    const a = this.client.address;
    return {
      franchiseeId,
      clientId: refs.clientId,
      client: refs.clientId ? undefined : this.client.toJobClientInput(),
      jobTypeId: refs.jobTypeId,
      jobSourceId: refs.jobSourceId,
      techId: refs.techId,
      serviceAreaId: refs.serviceAreaId,
      description: this.description,
      timezone: this.timezone,
      schedule: { startTime: this.start.toISOString(), endTime: this.end.toISOString(), isAllDay: false, isScheduled: true },
      address: { addressLine: a.addressLine, city: a.city, region: a.region, postalCode: a.postalCode, country: a.country, map: { latitude: a.lat, longitude: a.lng }, isPrimary: true, type: 'Home' },
      jobStatus: 'SUBMITTED',
      overrideCapacity: true,
    };
  }
}

export class JobBuilder extends Builder<JobData> {
  protected defaults() {
    const start = futureSlot(1, 10);
    return new JobData(new ClientBuilder().build(), '', '', `${uniqueName('Job')} – regression run`, start, addHours(start, ENV.defaultJobWindowHours), ENV.defaultTimezone, '');
  }
  build(): JobData {
    return Object.assign(this.defaults(), this.overrides);
  }
}

export const PayloadBuilder = {
  serviceArea: () => new ServiceAreaBuilder(),
  teamMember: () => new TeamMemberBuilder(),
  client: () => new ClientBuilder(),
  job: () => new JobBuilder(),
};
