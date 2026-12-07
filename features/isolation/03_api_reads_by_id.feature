@api @regression @isolation @isolation:api
Feature: Records of the other franchisee cannot be read by ID
  Changing a record ID in a request (dev tools, Postman) must not return another franchisee's
  client, job, notes, payments, files, calls or addresses. Each request is sent from the
  franchisee the user has SELECTED; denial (error / success:false / null) is expected.
  "shared" and "admin" belong to both franchisees, so these rows check that the SELECTED
  franchisee is enforced; "single-tenant" is a user who belongs to only one (strict outsider).

  Background:
    Given the shared isolation franchisees are configured
    And each franchisee has isolation fixtures created through the API

  Scenario Outline: <identity> working in <own> reads <target>'s records by ID
    When the "<identity>" identity works in franchisee "<own>"
    Then reading franchisee "<target>"'s records by ID should return none of its data:
      | operation                 |
      | getJobByJobId             |
      | getClientById             |
      | getServiceAreaById        |
      | listJobsByClientId        |
      | getNotesByJob             |
      | getNotesByClient          |
      | getActivityLogsByJobId    |
      | listJobAttachmentsByJobId |
      | listJobItemsByJobId       |
      | listPaymentsByJobId       |
      | getCallHistoryByJob       |
      | getCallHistoryByClient    |
      | getAddressesByClientId    |
      | getJobByJobNumber         |

    Examples: Shared user (Dispatcher in A, Manager in B)
      | identity | own | target |
      | shared   | A   | B      |
      | shared   | B   | A      |

    Examples: Franchisee admin of both
      | identity | own | target |
      | admin    | A   | B      |
      | admin    | B   | A      |

    @single-tenant-user
    Examples: User who belongs to only one franchisee
      | identity      | own | target |
      | single-tenant | A   | B      |
      | single-tenant | B   | A      |
