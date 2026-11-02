@ui @regression @team
Feature: Team members
  Admin adds users (who can log in) and subcontractors, and configures technicians:
  service areas, job types and daily job assignment capacity.

  Background:
    Given I am logged in as "admin"

  Scenario: Invite a User team member who can log in
    Given I open the "Team" page
    When I invite a new "User" team member with permission "tech"
    Then the invitation should be listed for the new member
    And no backend errors should have occurred

  Scenario: Add a Subcontractor team member (no login, takes jobs)
    Given I open the "Team" page
    When I invite a new "Subcontractor" team member with permission "tech"
    Then the new member should be listed as an active team member
    And no backend errors should have occurred

  Scenario: Technician is assignable in the new service area with job type and daily capacity
    Given a service area exists for zip "90012"
    And the test technician is assigned to the service area with job type "Locksmith" and daily capacity 3
    And I open the "Job Form" page
    When I choose job type "Locksmith"
    Then the test technician should be offered in "Assign Team Member" with remaining capacity

  @negative
  Scenario: Member details stay locked until a valid email is entered
    Given I open the "Team" page
    When I open the add team member dialog
    And I enter the email "not-an-email" for the new member
    Then the member name and phone fields should stay locked

  Scenario: Invitations tab lists pending invitations
    Given I open the "Team" page
    When I open the team invitations tab
    Then the "Team" table should show the columns "Email, Role, Invited on, Expires on, Status, Actions"

  @integrity
  Scenario: Add team member dialog is intact
    Given I open the "Team" page
    When I open the add team member dialog
    Then the add team member dialog should be intact
