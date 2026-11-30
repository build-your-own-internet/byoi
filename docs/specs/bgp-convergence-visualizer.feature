Feature: BGP convergence visualizer
  Replays what BGP did in the bgp-1 lab from the routers' own BIRD logs. It
  shows the evidence and leaves the diagnosis to the student.

  Rule: Collecting leaves the evidence alone

    Scenario: Collecting writes nothing to the logs
      Given a running bgp-1 lab
      When the learner runs byoi-visualize
      Then no router's log gains a line because of the collection

  Rule: Missing prerequisites are explained

    Scenario: No lab is running
      Given no bgp-1 router container exists
      When the learner runs byoi-visualize
      Then the app opens with no replay
      And it says how to build the lab and start a new test

    Scenario: Another chapter's lab is running
      Given the running router containers were built from another chapter
      When the learner runs byoi-visualize in future/bgp-1
      Then the app opens with no replay, as if no lab were running

    Scenario: bun is not installed
      Given bun is not installed
      When the learner runs byoi-visualize in future/bgp-1
      Then it exits with a failure status
      And it prints the command that installs bun

  Rule: The log view starts with what matters

    Scenario: No router chosen
      Given the app is serving the z7 run
      When a learner opens the app
      Then the Log tab shows lines from all 21 routers

    Scenario: Bookkeeping is hidden at first
      Given the app is serving the z7 run
      When a learner opens the app
      Then the log view shows messages, session state changes, route changes and errors
      And it shows no "already in kernel" line

  Rule: Every router is accounted for

    Scenario: Logs come from running and killed routers
      Given the bgp-1 lab was built with "byoi-rebuild --final"
      And router-g4 was stopped with docker kill
      When the learner runs byoi-visualize
      Then the run holds a BIRD log for each of the 21 routers
      And the app shows router-g4 as stopped, with the time of its last log line

    Scenario: A router without a log is reported
      Given router-z8 has no BIRD log
      When the learner runs byoi-visualize
      Then the replay opens with the other 20 routers' logs
      And the app names router-z8 as having no log

    Scenario: Large logs
      Given the routers' logs total more than 50 MB
      When the learner runs byoi-visualize
      Then it warns about the size and still opens the replay

  Rule: A running replay can be refreshed

    Scenario: Pulling the latest logs
      Given byoi-visualize is serving a replay of a running lab
      When the learner presses "Pull latest logs"
      Then the replay includes lines written since the previous pull

    Scenario: A failed pull keeps the current replay
      Given byoi-visualize is serving a replay
      And Docker can't be reached
      When the learner presses "Pull latest logs"
      Then the app says the pull failed and why
      And the current replay stays usable

    Scenario: The lab starts after the app
      Given the app is open with no replay
      And the bgp-1 lab has since been built
      When the learner presses "Pull latest logs"
      Then the replay opens

  Rule: The lab logs without any recording step

    Scenario: The exercise lab logs from the start
      Given the bgp-1 lab was built with "byoi-rebuild"
      When router-c2 starts with the config the exercise ships
      Then router-c2 writes every BIRD message to its BIRD log

    Scenario: Recording isn't needed in bgp-1
      When the learner runs "byoi-rebuild --final --record-data" in future/bgp-1
      Then the lab is built
      And byoi-rebuild says recording isn't needed because the logs are the recording

  Rule: Session state belongs to one end

    Scenario: Every session end comes up at startup
      Given the z7 run
      When the run is exported
      Then all 76 session ends are up before 22:49:40.000

    Scenario Outline: Neighbors drop z7 at their own times
      Given the z7 run
      When the run is exported
      Then <router>'s end of its session with z7 leaves the up state at <time>

      Examples:
        | router | time         |
        | z8     | 22:54:41.838 |
        | t5     | 22:54:59.560 |
        | z6     | 22:55:07.574 |
        | a4     | 22:55:20.854 |
        | n2     | 22:55:35.012 |
        | z5     | 22:55:39.174 |
        | t6     | 22:55:39.185 |

    Scenario: The two ends disagree
      Given the z7 run
      When the run is exported
      Then at 22:54:30.000 z7's end of the z7-t6 session is not up
      And at 22:54:30.000 t6's end of the z7-t6 session is up

    Scenario: Timers come from the session's own messages
      Given the z7 run
      When the run is exported
      Then z8's end of the z7-z8 session has a hold time of 240 s and a keepalive interval of 80 s
      And at 22:54:00.000 its last message received is at 22:51:39.388

    Scenario: Configured keepalive
      Given the triangle run, whose configs set hold time 15 and keepalive time 5
      When the run is exported
      Then A's end of A-B has a hold time of 15 s and a keepalive interval of 5 s

    Scenario: Neighbors with learner-chosen protocol names
      Given a run whose config names z8's protocol for z7 "upstream"
      When the run is exported
      Then "upstream" is z8's end of the z7-z8 session

  Rule: Every way a session ends is read

    Scenario Outline: Session ends in the triangle run
      Given the triangle run
      When the run is exported
      Then <end> leaves the up state at <time>
      And the log shows "<line>" at that time

      Examples:
        | end            | time         | line                              |
        | A's end of A-B | 22:50:27.295 | Shutdown requested                |
        | B's end of A-B | 22:50:27.296 | Received: Administrative shutdown |
        | A's end of A-B | 22:50:48.604 | Error: Hold timer expired         |
        | A's end of A-C | 22:51:45.085 | Connection closed                 |

  Rule: No log line is lost

    Scenario: Unrecognised lines
      Given a log containing a line the exporter doesn't recognise
      When the run is exported
      Then the export succeeds
      And the line appears in the log view when bookkeeping is shown
