import {personalMenuCalorieRangeV64} from '../services/stagingPersonalGoalTargetV5';

const format=(value:number)=>value.toLocaleString('ru-RU',{maximumFractionDigits:0});
/** Inline explanation of the existing menu admission range, not a new goal. */
export default function StagingMenuCalorieRangeV64({calories,enabled=true}:{calories:number;enabled?:boolean}){
 if(!enabled)return null;
 const range=personalMenuCalorieRangeV64(calories);if(!range)return null;
 return <p className="mt-1 text-xs leading-relaxed text-gray-700 dark:text-gray-300">Диапазон меню на день: <span className="font-medium">{format(range[0])}–{format(range[1])} ккал</span></p>;
}
