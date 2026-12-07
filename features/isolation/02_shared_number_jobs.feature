@ui @api @regression @isolation @role:admin
Feature: Shared caller number stays isolated across franchisees
  A and B can receive work from the same phone number while keeping their clients, service
  areas, subcontractors and jobs separate. The shared login is a Dispatcher in A and Manager
  in B; each job is created and progressed in the selected membership. A Dispatcher cannot
  set Done, so A's job goes to Done Pending Approval and A's admin approves it.

  Scenario: Create two clients and complete separate jobs for the same caller number
    Given the shared isolation franchisees are configured
    And I am logged in as "admin"
    And both franchisees have a service area drawn around ZIP code "90012"
    And each franchisee has an assignable subcontractor in that service area
    And an unused shared caller number is selected for both franchisees
    When the shared user creates a client and assigned job in each franchisee:
      | tenant | role       |
      | A      | Dispatcher |
      | B      | Manager    |
    Then the API should return separate tenant-owned clients and jobs for the shared number
    When I sign into staging as the shared franchisee user
    Then each tenant's client and job lists should contain only its own markers
    When the shared user moves each job through its role's statuses:
      | tenant | role       | progress status | final status          | not selectable |
      | A      | Dispatcher | In Progress     | Done Pending Approval | Done           |
      | B      | Manager    | In Progress     | Done                  |                |
    And the franchisee admin of tenant "A" approves its job as "Done"
    Then each job should be "Done" only in its owning franchisee
    And no backend errors should have occurred
