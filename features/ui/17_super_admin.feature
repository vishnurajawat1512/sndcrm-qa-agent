@ui @regression @super-admin
Feature: Super Admin module (SCRUM-435)
  The Super Admin control panel (/super-admin): access, franchisee list and details, onboarding
  wizard, phone numbers, notifications and the audit log.
  Writes are limited to a notification targeted only at the isolation test franchisee B (turned off
  straight after) and a create-wizard draft that is deleted at the end. Nothing is purchased,
  released, suspended or created as a real franchisee.

  # ---------------------------------------------------------------- access
  Scenario Outline: A franchisee <role> cannot open the Super Admin panel
    Given I am logged in as "<role>"
    Then opening the Super Admin panel should send me to my franchisee dashboard

    Examples: Admin
      | role  |
      | admin |

    @role:dispatch
    Examples: Dispatcher
      | role     |
      | dispatch |

  # ---------------------------------------------------------------- dashboard
  Scenario: The Super Admin dashboard totals match the lists behind them
    Given I am logged in as Super Admin
    Then the Super Admin dashboard totals should match the franchisee list and the phone inventory

  # ---------------------------------------------------------------- franchisee list
  Scenario: The franchisee list can be searched by name
    Given I am logged in as Super Admin
    When I open the Super Admin "Franchisees" section
    And I search the franchisee list for "Franchisee 2"
    Then every franchisee listed should match "Franchisee 2"

  Scenario Outline: The franchisee list can be filtered by status <status>
    Given I am logged in as Super Admin
    When I open the Super Admin "Franchisees" section
    And I filter the Super Admin list by "Status" "<status>"
    Then every row should show "<status>" in the "Status" column

    Examples:
      | status    |
      | Active    |
      | Suspended |

  Scenario Outline: The franchisee list can be sorted by <column>
    Given I am logged in as Super Admin
    When I open the Super Admin "Franchisees" section
    Then clicking the "<column>" header should sort the franchisee list ascending and then descending

    Examples:
      | column     |
      | Franchisee |
      | Jobs (30d) |

  Scenario: Franchisee details show the account, team, roles and jobs
    Given I am logged in as Super Admin
    When I open franchisee "Admin Franchisee" in the Super Admin panel
    Then the Overview tab should show the business name, owner email and account ID
    And the "Team" tab should list "$ADMIN_EMAIL"
    And the "Roles" tab should list "Admin, Dispatcher, Manager"
    And the "Jobs" tab should list at least one row

  # By design (SCRUM-451, closed 24 Nov 2026): the Roles tab is read-only for Super Admin.
  @by-design
  Scenario: Super Admin can create and edit a franchisee's roles and permissions
    Given I am logged in as Super Admin
    When I open franchisee "Admin Franchisee" in the Super Admin panel
    Then the Roles tab should let Super Admin create and edit roles

  # ---------------------------------------------------------------- onboarding wizard (SCRUM-345)
  Scenario: The onboarding wizard shows its steps and validates the account step
    Given I am logged in as Super Admin
    When I start creating a franchisee
    And I click Continue
    Then the wizard should show the steps "Account, Region, Essentials, Review" with "Account details" current
    And the wizard should show the errors:
      | Business name must be at least 3 characters   |
      | Owner first name must be at least 2 characters |
      | Owner last name must be at least 2 characters  |
      | Owner email is required                         |

  Scenario: After fixing the account step's errors, one Continue click moves on
    Given I am logged in as Super Admin
    When I start creating a franchisee
    And I click Continue
    And I fill the account step for a QA franchisee and continue
    Then the wizard should show the steps "Account, Region, Essentials, Review" with "Region" current
    And I delete the draft

  Scenario: An unfinished franchisee is saved as a draft and can be resumed
    Given I am logged in as Super Admin
    When I start creating a franchisee
    And I fill the account step for a QA franchisee and continue
    Then the wizard should show the steps "Account, Region, Essentials, Review" with "Region" current
    When I leave the wizard
    Then the draft should be listed under Drafts at step "Region" and resume with its values
    And I delete the draft

  # ---------------------------------------------------------------- phone numbers
  Scenario: The phone inventory can be filtered by status
    Given I am logged in as Super Admin
    When I open the Super Admin "Phone Numbers" section
    And I filter the Super Admin list by "Status" "Assigned"
    # Numbers used for call masking show "Masked" and count as assigned on the Assigned card.
    Then every row should show "Assigned|Masked" in the "Status" column

  Scenario: Releasing a phone number needs confirmation
    Given I am logged in as Super Admin
    When I open the Super Admin "Phone Numbers" section
    Then releasing a phone number should ask for confirmation, and Cancel should keep it

  Scenario: Unassigning a phone number needs confirmation
    Given I am logged in as Super Admin
    When I open the Super Admin "Phone Numbers" section
    Then unassigning a phone number should ask for confirmation, and Cancel should keep it assigned

  # ---------------------------------------------------------------- notifications and audit log
  Scenario: A targeted notification is sent, listed in history, turned off and audited
    Given I am logged in as Super Admin
    When I send a "Banner" notification targeted only at the isolation franchisee "B"
    Then the notification history should list it with its recipients
    When I turn the notification off from the history
    Then its status should be "cancelled"
    And the Audit Log should record "banner" for the notification by Super Admin

  Scenario: The Audit Log can be filtered by entity type
    Given I am logged in as Super Admin
    Then filtering the Audit Log by entity type "franchisee" should list only "franchisee" entries

  Scenario: The Audit Log can be exported as CSV
    Given I am logged in as Super Admin
    Then exporting the Audit Log should download a CSV with a header row
