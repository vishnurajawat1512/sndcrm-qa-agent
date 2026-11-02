@ui @regression @masking
Feature: Messaging and phone use call masking
  Technicians and customers never see each other's real numbers – calls and texts go
  through the franchisee's masked number.

  Background:
    Given I am logged in as "admin"

  Scenario: Franchisee has an active masked number
    Then the franchisee should have an active masked number

  Scenario Outline: <page> page does not expose technician personal numbers
    When I collect the phone numbers shown on the "<page>" page
    Then no technician personal number should be exposed

    Examples:
      | page      |
      | Messaging |
      | Calls     |
