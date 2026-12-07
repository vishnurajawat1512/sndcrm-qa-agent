@ui @regression @validation
Feature: Required fields are enforced on Book Job, Create Client and the Settings catalogues
  The browser blocks empty text inputs on its own, but the required pick-lists (job source,
  service location, ad source, team member) are custom controls the browser cannot check.
  SCRUM-444 showed one of them being skipped; these scenarios cover the others. Nothing may be
  saved: the checks look at the page, the requests sent and the API.

  Background:
    Given I am logged in as "admin"

  # ---------------------------------------------------------------- Book Job
  @negative
  Scenario Outline: A job cannot be booked without a <field>
    Given a service area exists for zip "90012"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I fill the rest of the job form for technician "Tech 1" leaving "<field>" empty
    And I click Create Job
    Then no job should have been saved for the new client
    And the form should tell the user "<message>"

    Examples:
      | field            | message                      |
      | Job Type         | Job type is required         |
      | Job Source       | Job source is required       |
      | Service Location | Service location is required |

  # ---------------------------------------------------------------- Create Client
  @negative
  Scenario: A client cannot be saved without an Ad Source
    Given a service area exists for zip "90012"
    And I open the "Client Form" page
    When I fill a new client with address and service location but no Ad Source
    And I save the client
    Then the client should not be saved
    And the form should tell the user "Ad source is required"

  # Found 1 Dec 2026: the form shows "Invalid input: expected string, received undefined" instead.
  @negative
  Scenario: A client cannot be saved without a service location, and the form says why
    Given a service area exists for zip "90012"
    And I open the "Client Form" page
    When I fill a new client with an Ad Source and address but no service location
    And I save the client
    Then the client should not be saved
    And the form should tell the user "Service location is required"

  # Found 1 Dec 2026: the field goes blank after a source is chosen.
  Scenario: The chosen Ad Source is shown in its field
    Given I open the "Client Form" page
    When I choose the Ad Source "Hockey" on the client form
    Then the Ad Source field should show "Hockey"

  # ---------------------------------------------------------------- Settings catalogues
  @negative
  Scenario Outline: The <catalogue> dialog asks for its required fields
    When I open the "<button>" dialog at "<route>"
    And I save the dialog without filling it
    Then the dialog should stay open and show "<messages>"
    And no "<mutation>" request should have been sent

    Examples:
      | catalogue   | route                 | button         | messages                                            | mutation        |
      | Job Types   | /settings/job-types   | Add Job Type   | Job type name is required                           | createJobType   |
      | Job Sources | /settings/job-sources | Add Job Source | Ad group name is required                           | createJobSource |
      | Price Book  | /price-book           | Add New        | Name is required, Price is required, Cost is required | createItem      |
