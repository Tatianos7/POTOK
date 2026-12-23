/** Verified setup facts for the one shared catalog. A resistance band is not necessarily
 * interchangeable with a mini-loop, and some movements require a fixed external anchor.
 * Keep classifications keyed to stable catalog_content_id (not display names or aliases). */
export type BandKind = 'mini_loop' | 'long_band';
export type BandAnchor = 'none' | 'optional' | 'required';
export type BandEquipmentProfile = { kind: BandKind; externalAnchor: BandAnchor; additionalSupport?: 'stable_seat' | 'stable_support' };
const mini = (additionalSupport?: 'stable_seat' | 'stable_support'): BandEquipmentProfile => ({kind:'mini_loop',externalAnchor:'none',...(additionalSupport?{additionalSupport}:{})});
const long = (externalAnchor: BandAnchor = 'none'): BandEquipmentProfile => ({kind:'long_band',externalAnchor});
export const bandEquipmentProfiles: Readonly<Record<string, BandEquipmentProfile>> = {
  standing_band_hip_abduction:mini(),
  standing_band_hamstring_curl:mini('stable_support'),
  standing_band_pull_apart:long(),
  seated_band_row:long('optional'),
  band_lat_pulldown:long('required'),
  band_biceps_curl:long(),
  band_overhead_triceps_extension:long('optional'),
  band_lateral_walk:mini(),
  band_glute_bridge:mini(),
  mini_band_squat:mini(),
  mini_band_clamshell:mini(),
  seated_mini_band_hip_abduction:mini('stable_seat'),
  quadruped_band_kickback:mini(),
  quadruped_band_fire_hydrant:mini(),
  mini_band_monster_walk:mini(),
  long_band_romanian_deadlift:long(),
  long_band_reverse_lunge:long(),
  standing_band_row:long('required'),
  single_arm_band_row:long('required'),
  band_straight_arm_pulldown:long('required'),
  band_face_pull:long('required'),
  band_standing_chest_press:long('required'),
  band_chest_fly:long('required'),
  band_resisted_push_up:long(),
  band_overhead_press:long(),
  band_lateral_raise:long(),
  band_front_raise:long(),
  band_external_rotation:long('required'),
  band_hammer_curl:long(),
  band_reverse_curl:long(),
  band_triceps_pushdown:long('required'),
  band_pallof_press:long('required'),
  band_woodchop:long('required'),
  band_dead_bug:long('required'),
};
export function getBandEquipmentLabel(profile: BandEquipmentProfile): string {
  const base=profile.kind==='mini_loop'?'Мини-резинка (короткая петля)':'Длинная резинка';
  const suffix=[profile.externalAnchor==='required'?'надёжное внешнее крепление':profile.externalAnchor==='optional'?'внешнее крепление необязательно':null,profile.additionalSupport==='stable_seat'?'устойчивый стул или скамья':profile.additionalSupport==='stable_support'?'устойчивая опора':null].filter(Boolean);
  return [base,...suffix].join('; ');
}
/** Shared eligibility helper for the future equipment filter/generator. No guessed
 * matches for unknown profiles, no assumption that a user has an external anchor. */
export function matchesBandEquipment(profile: BandEquipmentProfile | undefined, availability: { kinds: readonly BandKind[]; externalAnchor: boolean; stableSeat: boolean; stableSupport?: boolean }): boolean {
  return !!profile && availability.kinds.includes(profile.kind)
    && (profile.externalAnchor!=='required'||availability.externalAnchor)
    && (!profile.additionalSupport||(profile.additionalSupport==='stable_seat'?availability.stableSeat:availability.stableSupport||availability.stableSeat)===true);
}
