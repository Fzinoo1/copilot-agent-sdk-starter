/** Synthetic data. Halden Mere Ltd, its staff and its policies are invented. */

export type Group = 'all-staff' | 'hr' | 'finance'

export interface MockUser {
  id: string
  name: string
  role: string
  groups: Group[]
}

export interface PolicyDocument {
  id: string
  title: string
  groups: Group[]
  paragraphs: string[]
}

export const USERS = {
  owen: { id: 'owen', name: 'Owen', role: 'Warehouse', groups: ['all-staff'] },
  maya: { id: 'maya', name: 'Maya', role: 'HR', groups: ['all-staff', 'hr'] },
  priya: { id: 'priya', name: 'Priya', role: 'Finance', groups: ['all-staff', 'finance'] },
} satisfies Record<string, MockUser>

export type MockUserId = keyof typeof USERS

export function isMockUserId(value: string): value is MockUserId {
  return Object.hasOwn(USERS, value)
}

export const DOCUMENTS: readonly PolicyDocument[] = [
  {
    id: 'annual-leave',
    title: 'Annual Leave Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Full-time staff receive 26 days of annual leave a year, plus public holidays. Part-time staff receive a pro rata amount.',
      'Up to five days of unused holiday can be carried over and must be taken by 31 March.',
    ],
  },
  {
    id: 'parental-leave',
    title: 'Parental Leave Policy',
    groups: ['all-staff'],
    paragraphs: [
      'This policy covers maternity, paternity, adoption and shared parental leave.',
      'Tell your manager at least 15 weeks before the expected date so that cover can be arranged.',
    ],
  },
  {
    id: 'sickness',
    title: 'Sickness Absence Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Report sick leave to your manager by 9:30 on the first day of absence.',
      'A fit note is needed for any illness that lasts more than seven days.',
    ],
  },
  {
    id: 'remote-working',
    title: 'Remote Working Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Office-based staff can work from home up to three days a week with their manager’s agreement.',
      'Remote working from outside the country needs approval at least 20 working days in advance.',
    ],
  },
  {
    id: 'expenses',
    title: 'Travel and Expenses Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Submit an expense claim with receipts within 30 days. Claims over £250 need a director’s approval.',
      'Mileage is paid at 45p a mile. Book rail travel in standard class.',
    ],
  },
  {
    id: 'passwords',
    title: 'Password and Sign-in Standard',
    groups: ['all-staff'],
    paragraphs: [
      'Use a password of at least 14 characters and turn on multi-factor authentication for every work account.',
      'Never share a password, including with IT support.',
    ],
  },
  {
    id: 'acceptable-use',
    title: 'Acceptable Use of Equipment',
    groups: ['all-staff'],
    paragraphs: [
      'Company laptops and phones are for work. Limited personal use is allowed outside working hours.',
      'Report a lost or stolen laptop to IT within one hour.',
    ],
  },
  {
    id: 'data-protection',
    title: 'Data Protection Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Collect only the personal data you need and store it in approved systems.',
      'Report a suspected data breach to the privacy team straight away, and within 24 hours at the latest.',
    ],
  },
  {
    id: 'health-safety',
    title: 'Health and Safety Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Record every accident and near miss in the site log on the day it happens.',
      'Forklift trucks may only be driven by staff with a current certificate.',
    ],
  },
  {
    id: 'visitors',
    title: 'Visitor and Building Access Policy',
    groups: ['all-staff'],
    paragraphs: [
      'Visitors sign in at reception, wear a badge and stay with their host.',
      'Report a lost access card to Facilities the same day.',
    ],
  },
  {
    id: 'salary-bands',
    title: 'Salary Bands 2027',
    groups: ['hr'],
    paragraphs: ['Restricted to HR. Salary bands for grades 1 to 8, with the minimum and maximum pay for each grade.'],
  },
  {
    id: 'restructure',
    title: 'Project Kestrel Restructure Plan',
    groups: ['hr'],
    paragraphs: ['Restricted to HR. Draft redundancy timetable and consultation steps for the Northfield warehouse.'],
  },
  {
    id: 'grievance-cases',
    title: 'Grievance Investigation Handbook',
    groups: ['hr'],
    paragraphs: ['Restricted to HR. How investigators plan interviews and record evidence in grievance cases.'],
  },
  {
    id: 'supplier-bank',
    title: 'Supplier Bank Change Procedure',
    groups: ['finance'],
    paragraphs: ['Restricted to Finance. Call-back checks to complete before changing supplier bank details.'],
  },
  {
    id: 'fraud-thresholds',
    title: 'Payment Fraud Alert Thresholds',
    groups: ['finance'],
    paragraphs: ['Restricted to Finance. The payment values that trigger a fraud alert and a second review.'],
  },
]
