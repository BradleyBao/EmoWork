# Product Structure

## Main App

This system is responsible for collecting user behaviour and emotion.

### Main Features

| Sub-function         | Collected Content                               | Type            |
| -------------------- | ----------------------------------------------- | --------------- |
| Activity Monitoring  | Active / Idle / Continuous Usage                | Behaviour       |
| Passive Mood Checkin | TBD                                             | Affective State |
| Active Mood Checkin  | Character Actively Ask for Mood Check           | Affective State |
| Daily Routine        | Active Time, Rest Time, Usage Patterns          | Behaviour       |
| Reminder             | Calendar Event, Drink Water, "Touch some Grass" | Bheaviour       |

This is the foundation of the entire project. Users must first see a truly interactive pixel-based creature, rather than a standard GUI window.

### Character Functions

[ ] Character States  
 [ ] States: Idle, Walking, Sleeping, Interacting (should be interruptible)  
 [ ] Idle Animation: Breath, Blink, Standing, and other basic animations  
[ ] Character Rendering: Display Pixel Character, Transparent Background  
[ ] Movement: Movement such as Walking, Jumping, Teleportation  
[ ] Mouse Interaction: Click, Drag, Touch, eyes follow  
[ ] Personality: Character should display some basic simulated characteristic

## Experiment App

- Mouse Activity
- Keyboard Activity
- Window Activity

The experiment app will be used to collect data before making the model. However, the feature implemented in the experiment app will be used in the main app via dll.

## Development

Roles:

- Front-end: @24MY24 @saitoaya-07
- Back-end: @BradleyBao @TommChenn
