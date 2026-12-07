@api @regression @rbac
Feature: The API enforces role permissions, not only the UI
  The shared Dispatcher user, working in the admin's franchisee, may only view service areas and
  has no access to Job Types or Job Sources (those pages show Access Denied). The API must refuse
  the same changes. Edits re-send the current values, so nothing changes even if one is wrongly
  allowed; anything created or left over is removed after the scenario.
  Open bug SCRUM-475 (1 Dec 2026): service areas, job types, job sources and team members.

  Background:
    Given a service area exists for zip "90012"

  Scenario: A Dispatcher cannot create a service area
    Then a Dispatcher should not be able to create a service area

  Scenario: A Dispatcher cannot edit a service area
    Then a Dispatcher should not be able to edit the service area

  Scenario: A Dispatcher cannot delete a service area
    Then a Dispatcher should not be able to delete the service area

  Scenario: A Dispatcher cannot edit a job type
    Then a Dispatcher should not be able to edit job type "Locksmith"

  Scenario: A Dispatcher cannot edit a job source
    Then a Dispatcher should not be able to edit the first job source

  Scenario: A Dispatcher cannot edit a department
    Then a Dispatcher should not be able to edit a department

  Scenario: A Dispatcher cannot edit another team member's profile
    Then a Dispatcher should not be able to edit another team member's profile

  # Added 1 Dec 2026. The franchisee details gap was found then (same family as SCRUM-475).
  Scenario: A Dispatcher cannot change the franchisee's details
    Then a Dispatcher should not be able to change the franchisee's details

  Scenario: A Dispatcher cannot edit a Price Book item
    Then a Dispatcher should not be able to edit a Price Book item

  Scenario: A Dispatcher cannot edit a message template (SCRUM-212)
    Then a Dispatcher should not be able to edit a message template

  Scenario: A Dispatcher cannot create a department
    Then a Dispatcher should not be able to create a department

  Scenario: A Dispatcher cannot change their own role's permissions
    Then a Dispatcher should not be able to change their own role's permissions
