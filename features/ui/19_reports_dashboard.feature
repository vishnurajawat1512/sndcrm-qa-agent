@ui @regression @reports
Feature: Reports and Dashboard module (SCRUM-439)
  Jobs, Sales, Payments, Commissions and Job Statistics reports: correct numbers, Job Statistics
  against the Dashboard, sort, filters and export on every report, phone and tablet layout
  (SCRUM-301) and the dashboard colour scheme setting (SCRUM-298).

  Background:
    Given I am logged in as "admin"

  # ---------------------------------------------------------------- numbers
  Scenario: Job Statistics and the Dashboard show the same job counts
    Then the Job Statistics report should match the dashboard Job Status counts

  Scenario: A new job shows in the Jobs report with the right details
    Given a service area exists for zip "90012"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then the Jobs report should list the job with its client, type, service area, status and technician

  Scenario: A payment shows in the Payments report and in its total
    Given a service area exists for zip "90012"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I record a "cash" payment of 37.25 on the job
    Then the Payments report should list the payment of 37.25 and include it in the total amount

  # ---------------------------------------------------------------- sort
  Scenario Outline: The <report> report can be sorted by <column>
    Then sorting the "<report>" report by "<column>" should order it ascending, then descending

    Examples:
      | report      | column    |
      | Jobs        | Status    |
      | Jobs        | Scheduled |
      | Sales       | Total     |
      | Payments    | Type      |
      | Commissions | Job #     |

  # ---------------------------------------------------------------- filters
  Scenario: The Jobs report can be filtered by status
    Then filtering the Jobs report by status "Submitted" should list only "SUBMITTED" jobs

  # ---------------------------------------------------------------- export
  Scenario Outline: The <report> report can be exported
    Then exporting the "<report>" report should download a file with its rows

    Examples:
      | report         |
      | Jobs           |
      | Sales          |
      | Payments       |
      | Commissions    |
      | Job Statistics |

  # ---------------------------------------------------------------- phone and tablet (SCRUM-301)
  Scenario Outline: The <report> report is usable on a <device>
    Then the "<report>" report should be usable at <width>x<height>

    Examples:
      | report         | device | width | height |
      | Jobs           | phone  | 390   | 844    |
      | Job Statistics | phone  | 390   | 844    |
      | Payments       | phone  | 390   | 844    |
      | Jobs           | tablet | 820   | 1180   |
      | Job Statistics | tablet | 820   | 1180   |

  # ---------------------------------------------------------------- colour scheme (SCRUM-298)
  Scenario: The dashboard colour scheme can be set
    Then there should be a dashboard colour scheme setting
