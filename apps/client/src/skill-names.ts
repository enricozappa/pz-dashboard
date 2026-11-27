// Build 42 English labels for IDs whose spelling differs from the in-game name.
const englishSkillNames = new Map<string, string>([
  ['Blacksmith', 'Blacksmithing'],
  ['Blunt', 'Long Blunt'],
  ['Doctor', 'First Aid'],
  ['Electricity', 'Electrical'],
  ['Farming', 'Agriculture'],
  ['FirstAid', 'First Aid'], // Also used in the mock snapshot.
  ['FlintKnapping', 'Knapping'],
  ['Husbandry', 'Animal Care'],
  ['Lightfoot', 'Lightfooted'],
  ['LongBlade', 'Long Blade'],
  ['Melting', 'Smelting'],
  ['MetalWelding', 'Welding'],
  ['PlantScavenging', 'Foraging'],
  ['SmallBlade', 'Short Blade'],
  ['SmallBlunt', 'Short Blunt'],
  ['Sneak', 'Sneaking'],
  ['Sprinting', 'Running'],
  ['Woodwork', 'Carpentry']
]);

export function skillDisplayName(id: string) {
  return englishSkillNames.get(id) ?? id;
}
