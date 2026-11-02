@ui @regression @lists
Feature: List pages
  Jobs, clients, service areas and team members are shown in searchable, paged tables.

  Background:
    Given I am logged in as "admin"

  Scenario Outline: <page> list shows the expected columns
    Given I open the "<page>" page
    Then the "<page>" table should show the columns "<columns>"

    Examples:
      | page          | columns                                                                                                |
      | Jobs          | Job #, Status, Client, Phone, Schedule, Service Area, Job Type, Address, Zip Code, Tech, Total Price, Created At |
      | Clients       | ID, Name, Company, Address, Phone, Alt Phone, Created                                                  |
      | Service Areas | Name, Service Location, Zipcodes, Enabled, Created At, Actions                                         |
      | Team          | Name, Email, Status, Role, Access hours                                                                |

  @negative
  Scenario Outline: <page> search without a match shows an empty state
    Given I open the "<page>" page
    When I search the "<page>" list for a term that matches nothing
    Then the "<page>" list should show no results

    Examples:
      | page          |
      | Jobs          |
      | Clients       |
      | Service Areas |
      | Team          |

  Scenario Outline: Jobs status filter "<status>" lists only <status> jobs
    Given I open the "Jobs" page
    When I filter the jobs by status "<status>"
    Then every listed job should have status "<status>"

    Examples:
      | status                |
      | Submitted             |
      | In Progress           |
      | Pending               |
      | Estimate              |
      | Done Pending Approval |

  Scenario: Jobs list pages through results
    Given I open the "Jobs" page
    When I go to the next page of jobs
    Then the jobs list should show page 2 with different jobs
