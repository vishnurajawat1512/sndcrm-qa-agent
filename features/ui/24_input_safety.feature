@ui @regression @validation @security
Feature: Text that looks like HTML or script is stored and shown as plain text
  A client name is user-entered text that appears in lists, detail pages and search results.
  It must be kept exactly as typed and never be turned into markup or run as script.
  The client is created through the API and removed after the scenario.

  Background:
    Given I am logged in as "admin"

  Scenario: A client name containing an HTML image tag is shown as text everywhere
    When I try to create a client via the API with "firstName" set to "<img src=x onerror=alert(1)>"
    Then the client should be saved with the name exactly as entered
    And the client name should be shown as plain text in the Clients list, the client page and global search
