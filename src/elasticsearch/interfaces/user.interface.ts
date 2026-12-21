export interface IApplication {
  cohortId: string;
  formId?: string;
  submissionId?: string;
  cohortmemberstatus?: string;
  /**
   * Country snapshot taken when the user applied to this cohort
   * (CohortMembers.user_cohort_country_id → countries.name). Null when no
   * snapshot exists — unlike the `applicationCountry` *filter*, this display
   * value is NOT coalesced to the live profile country. While the cohort's
   * Application End Date has not passed, a profile currentCountry change
   * re-resolves it; after that it is frozen.
   */
  applicationCountry?: string | null;
  /** countries.id of `applicationCountry` (CohortMembers.user_cohort_country_id). */
  applicationCountryId?: string | null;
  formstatus: string;
  completionPercentage?: number; // FIXED: Add completionPercentage from form submission
  lastSavedAt: string;
  submittedAt: string;
  formData?: {
    [pageId: string]: {
      [fieldId: string]: any;
    };
  };
  cohortDetails: {
    name: string;
    status: string;
    [key: string]: any;
  };
  progress: {
    pages: {
      [key: string]: {
        completed: boolean;
        fields: {
          [key: string]: any;
        };
      };
    };
    overall: {
      total: number;
      completed: number;
    };
  };
}

export interface ICourse {
  courseId: string;
  progress: number;
  courseDetails: Record<string, any>;
}

export interface IProfile {
  userId: string;
  username: string;
  firstName: string;
  lastName: string;
  middleName: string;
  email: string;
  mobile: string;
  mobileCountryCode: string;
  mobileConsent?: boolean;
  referLink?: string;
  gender: string;
  dob: string;
  country: string;
  permanentCountry?: string;
  currentCountry?: string;

  status: string;
  auto_tags?: string[];
  customFields: Record<string, any>;
}

export interface IFormField {
  type: string;
  title: string;
  fieldId: string;
  value: any;
  enum?: string[];
  format?: string;
  order?: number;
  coreField?: number;
}

export interface IFormPage {
  title: string;
  pageOrder: number;
  fields: {
    [fieldId: string]: IFormField;
  };
}

export interface IUser {
  userId: string;
  profile: IProfile;
  applications: IApplication[];
  courses: ICourse[];
  createdAt: string;
  updatedAt: string;
}

/** Application country of one cohort membership, as written to ES applications. */
export interface ApplicationCountry {
  applicationCountryId: string | null;
  applicationCountry: string | null;
}
