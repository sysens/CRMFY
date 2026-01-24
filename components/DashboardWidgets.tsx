import React from 'react';
import { LucideIcon, History, ArrowUpRight, ArrowDownRight, Minus, Briefcase, Target, Clock, TrendingUp } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface StatCardProps {
  title: string;
  value: string;
  subtitle?: string;
  trend?: string;
  trendValue?: number;
  trendPeriod?: string;
  textColor?: string;
  subtextLineColor?: string;
  onClick?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  title = '',
  value = '0',
  subtitle,
  trend,
  trendValue,
  trendPeriod,
  textColor = 'text-foreground',
  subtextLineColor = 'bg-border',
  onClick
}) => {
  const safeTrendValue = trendValue !== undefined && !isNaN(trendValue) && isFinite(trendValue) ? trendValue : undefined;
  const isPositive = safeTrendValue !== undefined && safeTrendValue > 0;
  const isNegative = safeTrendValue !== undefined && safeTrendValue < 0;

  return (
    <Card 
      className={cn(
        "h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden",
        onClick && "cursor-pointer active:scale-[0.98]"
      )}
      onClick={onClick}
    >
      <CardContent className="p-2 sm:p-3 md:p-4 lg:p-5 h-full flex flex-col justify-between min-h-[100px] sm:min-h-[120px]">
        <div className="min-w-0">
          <h3 className="text-[8px] sm:text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1 sm:mb-1.5 truncate leading-tight">{title}</h3>
          <div className={cn("text-base sm:text-xl md:text-2xl lg:text-3xl font-black tracking-tight mb-0.5 sm:mb-1 truncate", textColor)}>{value}</div>
          {subtitle && (
            <div className="text-[10px] sm:text-xs font-semibold text-muted-foreground mb-0.5 sm:mb-1 truncate">{subtitle}</div>
          )}
        </div>
        
        <div className="mt-1 sm:mt-1.5">
          <div className={cn("h-0.5 w-6 sm:w-8 md:w-10 rounded-full mb-1.5 sm:mb-2 md:mb-3", subtextLineColor)}></div>
        {safeTrendValue !== undefined && (
              <div className="flex items-center gap-1 flex-wrap">
                <div className={cn(
                  "flex items-center text-[8px] sm:text-[10px] md:text-xs font-bold px-1 py-0.5 rounded-md",
                  isPositive ? "text-green-500 bg-green-500/10" : isNegative ? "text-destructive bg-destructive/10" : "text-muted-foreground bg-secondary"
                )}>
                  {isPositive ? <ArrowUpRight size={8} className="mr-0.5" /> : isNegative ? <ArrowDownRight size={8} className="mr-0.5" /> : <Minus size={8} className="mr-0.5" />}
                  {Math.abs(Math.round(safeTrendValue))}%
                </div>
                {trendPeriod && (
                  <span className="text-[7px] sm:text-[9px] text-muted-foreground font-medium truncate max-w-[60px] sm:max-w-none">{trendPeriod}</span>
                )}
              </div>
            )}
            {!safeTrendValue && trend && (
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-sm sm:text-base font-bold text-green-500">{trend}</span>
              {trendPeriod && (
                <span className="text-[7px] sm:text-[9px] text-muted-foreground font-medium truncate">{trendPeriod}</span>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

export const SimpleStatCard: React.FC<{ title: string; value: string; icon?: LucideIcon; onClick?: () => void }> = ({ title = '', value = '0', icon: Icon, onClick }) => {
  return (
    <Card 
      className={cn(
        "h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden",
        onClick && "cursor-pointer active:scale-[0.98]"
      )}
      onClick={onClick}
    >
      <CardContent className="p-2 sm:p-3 md:p-4 lg:p-5 h-full flex flex-col justify-center min-h-[100px] sm:min-h-[120px]">
        <div className="flex justify-between items-start mb-1 sm:mb-1.5">
          <h3 className="text-[8px] sm:text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-wider truncate leading-tight pr-1">{title || 'Statistika'}</h3>
          {Icon && <Icon size={10} className="text-muted-foreground opacity-50 shrink-0" />}
        </div>
        <div className="text-base sm:text-xl md:text-2xl lg:text-3xl font-black text-foreground tracking-tight truncate">{value || '0'}</div>
      </CardContent>
    </Card>
  );
};

interface Activity {
  id?: string;
  user?: { name?: string };
  action?: string;
  entityType?: string;
  createdAt?: string;
}

export const RecentActivityCard: React.FC<{ activities: Activity[] }> = ({ activities = [] }) => {
  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-3 sm:p-4 md:p-5 h-full flex flex-col">
          <div className="flex items-center gap-1.5 sm:gap-2 mb-3 sm:mb-4 text-muted-foreground">
            <History size={14} className="sm:hidden" />
            <History size={18} className="hidden sm:block" />
            <h3 className="font-bold text-[10px] sm:text-xs uppercase tracking-wider">So'nggi harakatlar</h3>
          </div>
          <div className="flex-1 space-y-3 sm:space-y-4 overflow-y-auto pr-1 scrollbar-hide max-h-[200px] sm:max-h-[250px] md:max-h-[300px]">
            {activities.map((a, i) => {
              const userName = a?.user?.name || 'Noma\'lum';
              const userInitial = userName[0] || 'N';
              const action = a?.action?.replace(/_/g, ' ') || 'harakat';
              const entityType = a?.entityType?.toLowerCase() || '';
              const createdAt = a?.createdAt ? new Date(a.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
              
              return (
                <div key={a?.id || i} className="flex gap-2 sm:gap-3 text-[10px] sm:text-xs">
                  <div className="shrink-0 w-6 h-6 sm:w-8 sm:h-8 rounded-full bg-secondary flex items-center justify-center font-bold text-primary text-[10px] sm:text-xs">
                    {userInitial}
                  </div>
                  <div className="flex-1 space-y-0.5 sm:space-y-1 min-w-0">
                    <div className="flex justify-between gap-1 sm:gap-2">
                      <span className="font-bold truncate">{userName}</span>
                      <span className="text-[8px] sm:text-[9px] text-muted-foreground opacity-50 whitespace-nowrap">{createdAt}</span>
                    </div>
                    <p className="text-muted-foreground leading-snug truncate sm:whitespace-normal">
                      <span className="text-foreground font-medium">{action}</span> {entityType}
                    </p>
                  </div>
                </div>
              );
            })}
            {activities.length === 0 && (
              <div className="text-xs sm:text-sm text-muted-foreground text-center py-6 sm:py-10 italic">Harakatlar mavjud emas</div>
            )}
          </div>
      </CardContent>
    </Card>
  );
};

interface ManagerData {
  id: string;
  name: string;
  dealCount: number;
  totalValueCents: number;
}

interface ManagerListCardProps {
  managers?: ManagerData[];
  onClickManager?: (id: string) => void;
}

export const ManagerListCard: React.FC<ManagerListCardProps> = ({ managers = [], onClickManager }) => {
  const totalCount = managers.reduce((sum, m) => sum + (m?.dealCount || 0), 0);
  const totalValue = managers.reduce((sum, m) => sum + (m?.totalValueCents || 0), 0);

  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 flex flex-col">
      <CardContent className="p-3 sm:p-4 md:p-5 flex flex-col h-full">
          <div className="flex justify-between items-start mb-4 sm:mb-6">
            <div>
              <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider">Menejerlar bo'yicha bitimlar</h3>
              <div className="text-xl sm:text-2xl md:text-3xl font-black text-foreground mt-0.5 sm:mt-1">{totalCount.toLocaleString()}</div>
              <div className="text-xs sm:text-sm font-semibold text-muted-foreground">${(totalValue / 100).toLocaleString()}</div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-3 sm:space-y-4 pr-1 scrollbar-hide">
            {managers.map((manager, idx) => {
               const dealCount = manager?.dealCount || 0;
               const totalValueCents = manager?.totalValueCents || 0;
               const percentage = totalCount > 0 ? (dealCount / totalCount) * 100 : 0;
               return (
                <div 
                  key={manager?.id || idx} 
                  className={cn(
                    "group",
                    onClickManager && "cursor-pointer"
                  )}
                  onClick={() => manager?.id && onClickManager?.(manager.id)}
                >
                  <div className="flex justify-between items-center text-xs sm:text-sm mb-1.5 sm:mb-2">
                    <span className="font-semibold text-foreground truncate mr-2 group-hover:text-primary transition-colors">
                      {manager?.name || 'Noma\'lum'} <span className="text-primary font-black ml-0.5 sm:ml-1">{dealCount}</span>
                    </span>
                    <span className="text-[10px] sm:text-xs font-bold text-muted-foreground whitespace-nowrap">
                      ${(totalValueCents / 100).toLocaleString()}
                    </span>
                  </div>
                  <div className="h-1.5 sm:h-2 w-full bg-secondary rounded-full overflow-hidden">
                    <div 
                      className="h-full rounded-full bg-primary transition-all duration-500" 
                      style={{ width: `${percentage}%` }}
                    ></div>
                  </div>
                </div>
              );
            })}
            {managers.length === 0 && (
              <div className="text-xs sm:text-sm text-muted-foreground text-center py-6 sm:py-10 italic">Faol menejerlar topilmadi</div>
            )}
          </div>
      </CardContent>
    </Card>
  );
};

export const UnsortedLeadsCard: React.FC<{ count: number; onClick?: () => void }> = ({ count = 0, onClick }) => {
  const safeCount = Math.max(0, count || 0);
  return (
    <Card 
      className={cn(
        "h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden",
        onClick && "cursor-pointer active:scale-[0.98]"
      )}
      onClick={onClick}
    >
      <CardContent className="p-2 sm:p-3 md:p-4 lg:p-5 h-full flex flex-col justify-center text-center min-h-[100px] sm:min-h-[120px]">
        <h3 className="text-[8px] sm:text-[10px] md:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1 truncate">Saralanmagan lidlar</h3>
        <div className={cn("text-xl sm:text-2xl md:text-4xl font-black tracking-tighter", safeCount > 0 ? "text-amber-500 animate-pulse" : "text-muted-foreground")}>{safeCount}</div>
        <div className="text-[7px] sm:text-[9px] font-bold text-muted-foreground uppercase mt-1 truncate">biriktirish kutilmoqda</div>
      </CardContent>
    </Card>
  );
};

interface TopDeal {
  id?: string;
  name?: string;
  valueCents?: number;
  contactName?: string;
  stageName?: string;
}

export const TopDealsCard: React.FC<{ deals: TopDeal[]; onClickDeal?: (id: string) => void }> = ({ deals = [], onClickDeal }) => {
  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-3 sm:p-4 md:p-5 h-full flex flex-col">
        <div className="flex justify-between items-center mb-4 sm:mb-6">
          <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider">Eng yaxshi ochiq bitimlar</h3>
          <Briefcase size={14} className="text-primary opacity-50 sm:hidden" />
          <Briefcase size={16} className="text-primary opacity-50 hidden sm:block" />
        </div>
        <div className="flex-1 space-y-3 sm:space-y-4">
          {deals.map((deal, idx) => {
            const valueCents = deal?.valueCents || 0;
            const contactName = deal?.contactName || 'Noma\'lum';
            const stageName = deal?.stageName || '-';
            const dealName = deal?.name || 'Nomsiz bitim';
            
            return (
              <div key={deal?.id || idx} className="flex justify-between items-center group">
                <div className="flex flex-col min-w-0 pr-2">
                  <span 
                    className="text-xs sm:text-sm font-bold truncate group-hover:text-primary transition-colors cursor-pointer"
                    onClick={() => deal?.id && onClickDeal?.(deal.id)}
                  >
                    {dealName}
                  </span>
                  <div className="flex items-center gap-1.5 sm:gap-2 text-[9px] sm:text-[10px] text-muted-foreground font-medium uppercase tracking-tight">
                    <span className="truncate">{contactName}</span>
                    <span className="text-[7px] sm:text-[8px] opacity-30">•</span>
                    <span className="text-primary/70 truncate">{stageName}</span>
                  </div>
                </div>
                <div className="text-xs sm:text-sm font-black text-foreground whitespace-nowrap">
                  ${(valueCents / 100).toLocaleString()}
                </div>
              </div>
            );
          })}
          {deals.length === 0 && (
            <div className="text-xs sm:text-sm text-muted-foreground text-center py-6 sm:py-10 italic">Ochiq bitimlar topilmadi</div>
          )}
        </div>
      </CardContent>
    </Card>
  );
};

interface TargetStats {
  targetCents: number;
  actualCents: number;
  fulfillment: number;
  period: string;
}

export const TargetVsActualCard: React.FC<{ stats: TargetStats | null }> = ({ stats }) => {
  if (!stats) {
    return (
      <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
        <CardContent className="p-3 sm:p-4 md:p-6 flex flex-col items-center justify-center text-center space-y-1.5 sm:space-y-2 h-full">
          <Target className="w-8 h-8 sm:w-10 sm:h-10 text-muted-foreground opacity-20 mb-1.5 sm:mb-2" />
          <h3 className="font-bold text-xs sm:text-sm">Savdo rejasi o'rnatilmagan</h3>
          <p className="text-[10px] sm:text-xs text-muted-foreground">Ushbu davr uchun savdo rejasi topilmadi.</p>
        </CardContent>
      </Card>
    );
  }

  const targetCents = stats.targetCents || 0;
  const actualCents = stats.actualCents || 0;
  const fulfillment = Math.max(0, Math.round(stats.fulfillment || 0));
  const isTargetMet = fulfillment >= 100;
  const period = stats.period || 'oylik';

  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden">
      <CardContent className="p-3 sm:p-4 md:p-6">
        <div className="flex justify-between items-start mb-4 sm:mb-6">
          <div>
            <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider mb-0.5 sm:mb-1">Reja va Haqiqat</h3>
            <div className="flex items-baseline gap-1 sm:gap-2 flex-wrap">
              <span className="text-xl sm:text-2xl md:text-3xl font-black text-foreground tracking-tighter">${(actualCents / 100).toLocaleString()}</span>
              <span className="text-xs sm:text-sm font-bold text-muted-foreground">/ ${(targetCents / 100).toLocaleString()}</span>
            </div>
          </div>
          <div className={cn(
            "p-1.5 sm:p-2 rounded-lg sm:rounded-xl",
            isTargetMet ? "bg-green-500/10 text-green-500" : "bg-primary/10 text-primary"
          )}>
            <TrendingUp size={16} className="sm:hidden" />
            <TrendingUp size={20} className="hidden sm:block" />
          </div>
        </div>

        <div className="space-y-3 sm:space-y-4">
          <div className="flex justify-between items-end">
            <div className="space-y-0.5 sm:space-y-1">
              <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Bajarilish darajasi</span>
              <div className={cn("text-lg sm:text-xl md:text-2xl font-black", isTargetMet ? "text-green-500" : "text-primary")}>
                {fulfillment}%
              </div>
            </div>
            <div className="text-right">
              <span className="text-[9px] sm:text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Davr</span>
              <div className="text-xs sm:text-sm font-bold capitalize">{period}</div>
            </div>
          </div>

          <div className="relative h-3 sm:h-4 w-full bg-secondary rounded-full overflow-hidden">
            <div 
              className={cn(
                "h-full rounded-full transition-all duration-1000 ease-out",
                isTargetMet ? "bg-green-500 shadow-[0_0_10px_rgba(34,197,94,0.5)]" : "bg-primary"
              )}
              style={{ width: `${Math.min(100, fulfillment)}%` }}
            />
          </div>
          
          <p className="text-[10px] sm:text-[11px] text-muted-foreground italic">
            {isTargetMet 
              ? "Tabriklaymiz! Reja muvaffaqiyatli bajarildi." 
              : `Reja bajarilishiga yanada ${Math.max(0, 100 - fulfillment).toFixed(1)}% qoldi.`}
          </p>
        </div>
      </CardContent>
    </Card>
  );
};

export const DealDurationCard: React.FC<{ avgDays: number }> = ({ avgDays = 0 }) => {
  const safeDays = isNaN(avgDays) || !isFinite(avgDays) ? 0 : Math.max(0, avgDays);
  
  return (
    <Card className="h-full border-border bg-card shadow-sm hover:shadow-md transition-all duration-200">
      <CardContent className="p-3 sm:p-4 md:p-6 h-full flex flex-col">
        <div className="flex justify-between items-start mb-3 sm:mb-4">
          <h3 className="text-[10px] sm:text-xs font-bold text-muted-foreground uppercase tracking-wider">O'rtacha bitim muddati</h3>
          <Clock className="text-muted-foreground opacity-50" size={14} />
        </div>
        
        <div className="flex-1 flex flex-col justify-center">
          <div className="text-3xl sm:text-4xl md:text-5xl font-black text-primary tracking-tighter mb-0.5 sm:mb-1">
            {safeDays.toFixed(1)}
            <span className="text-base sm:text-lg md:text-xl ml-0.5 sm:ml-1 text-muted-foreground font-bold uppercase tracking-tight">kun</span>
          </div>
          <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground leading-snug">
            Bitim yaratilganidan to muvaffaqiyatli yopilguniga qadar o'tgan o'rtacha vaqt.
          </p>
        </div>

        <div className="mt-3 sm:mt-4 pt-3 sm:pt-4 border-t border-border">
          <div className="flex items-center gap-1.5 sm:gap-2 text-green-500">
            <ArrowDownRight size={12} className="sm:hidden" />
            <ArrowDownRight size={14} className="hidden sm:block" />
            <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest">Muddati kamaymoqda</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
